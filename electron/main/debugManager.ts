import { randomUUID } from 'node:crypto';
import type { CompilerInfo, DebugState, DebugWatchValue, GdbInfo } from '@shared/domain';
import type {
  DebugActionRequest,
  DebugActionResponse,
  DebugStartRequest,
  DebugStartResponse
} from '@shared/ipc-contracts';
import {
  cleanupUnit,
  compileForDebug,
  validateSourceFiles,
  type CompiledUnit,
  type SourceFile
} from '../toolchain/compilerRunner';
import { GdbSession, type GdbStopSnapshot } from '../debugger/gdbSession';
import { gdbSafeDir, gdbSafeExePath } from '../debugger/gdbPaths';

interface SessionEntry {
  id: string;
  session: GdbSession;
  unit: CompiledUnit;
  watch: string[];
  lastSnapshot: GdbStopSnapshot;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Управляет активными сессиями отладки: сборка под отладку, GDB-сессия, уборка ресурсов. */
export class DebugManager {
  private sessions = new Map<string, SessionEntry>();

  constructor(
    private readonly getCompiler: () => Promise<CompilerInfo | null>,
    private readonly getGdb: (compiler: CompilerInfo | null) => Promise<GdbInfo | null>
  ) {}

  async start(req: DebugStartRequest): Promise<DebugStartResponse> {
    const compiler = await this.getCompiler();
    if (!compiler) {
      return { ok: false, error: 'Компилятор C++ не найден. Проверьте настройки тулчейна.' };
    }
    const files = Array.isArray(req.files) ? req.files : [];
    const invalid = validateSourceFiles(files as SourceFile[]);
    if (invalid) return { ok: false, error: invalid };

    const gdb = await this.getGdb(compiler);
    if (!gdb) {
      return {
        ok: false,
        error:
          'Отладчик gdb не найден. Установите gdb (MSYS2: mingw-w64-ucrt-x86_64-gdb) и повторите попытку.'
      };
    }

    let unit: CompiledUnit;
    try {
      unit = await compileForDebug(files as SourceFile[], { compiler });
    } catch (error) {
      return { ok: false, error: errorText(error) };
    }
    if (!unit.compile.ok) {
      await cleanupUnit(unit);
      return {
        ok: false,
        compile: unit.compile,
        error: 'Не удалось собрать программу для отладки — исправьте ошибки компиляции.'
      };
    }

    const id = randomUUID();
    const breakpoints = Array.isArray(req.breakpoints) ? req.breakpoints : [];
    const session = new GdbSession({
      gdbPath: gdb.path,
      exePath: gdbSafeExePath(unit.outputPath),
      cwd: gdbSafeDir(unit.tempDir),
      breakpoints
    });
    try {
      const snapshot = await session.start();
      const watch = Array.isArray(req.watchExpressions)
        ? req.watchExpressions.filter((expression): expression is string => typeof expression === 'string')
        : [];
      const entry: SessionEntry = { id, session, unit, watch, lastSnapshot: snapshot };
      this.sessions.set(id, entry);
      return { ok: true, state: await this.buildState(entry, snapshot) };
    } catch (error) {
      await session.stop().catch(() => undefined);
      await cleanupUnit(unit);
      return { ok: false, error: errorText(error) };
    }
  }

  async action(req: DebugActionRequest): Promise<DebugActionResponse> {
    const entry = this.sessions.get(req.sessionId);
    if (!entry) {
      return { ok: false, error: 'Сессия отладки не найдена — возможно, она уже завершена.' };
    }
    try {
      let snapshot: GdbStopSnapshot;
      switch (req.action) {
        case 'continue':
          snapshot = await entry.session.continue();
          break;
        case 'next':
          snapshot = await entry.session.next();
          break;
        case 'step':
          snapshot = await entry.session.step();
          break;
        case 'finish':
          snapshot = await entry.session.finish();
          break;
        case 'restart':
          snapshot = await entry.session.restart();
          break;
        case 'set-breakpoints':
          snapshot = await entry.session.setBreakpoints(Array.isArray(req.breakpoints) ? req.breakpoints : []);
          break;
        case 'set-watch':
          entry.watch = Array.isArray(req.watchExpressions)
            ? req.watchExpressions.filter((expression): expression is string => typeof expression === 'string')
            : [];
          snapshot = await entry.session.refresh();
          break;
        case 'select-frame':
          snapshot = await entry.session.selectFrame(req.frameLevel ?? 0);
          break;
        default:
          return { ok: false, error: 'Неизвестное действие отладчика' };
      }
      return { ok: true, state: await this.buildState(entry, snapshot) };
    } catch (error) {
      return { ok: false, error: errorText(error) };
    }
  }

  async stop(sessionId: string): Promise<{ ok: boolean }> {
    const entry = this.sessions.get(sessionId);
    if (!entry) return { ok: true };
    this.sessions.delete(sessionId);
    try {
      await entry.session.stop();
    } finally {
      await cleanupUnit(entry.unit);
    }
    return { ok: true };
  }

  /** Останавливает все сессии (вызывается при закрытии приложения). */
  async disposeAll(): Promise<void> {
    for (const id of [...this.sessions.keys()]) {
      await this.stop(id).catch(() => undefined);
    }
  }

  private async buildState(entry: SessionEntry, snapshot: GdbStopSnapshot): Promise<DebugState> {
    entry.lastSnapshot = snapshot;
    let watch: DebugWatchValue[];
    if (entry.watch.length === 0) {
      watch = [];
    } else if (snapshot.status === 'paused') {
      watch = await entry.session.evaluate(entry.watch);
    } else {
      watch = entry.watch.map((expression) => ({ expression, value: '—' }));
    }
    const top = snapshot.frames[0];
    return {
      sessionId: entry.id,
      status: snapshot.status,
      ...(snapshot.reason !== undefined ? { reason: snapshot.reason } : {}),
      ...(snapshot.exitCode !== undefined ? { exitCode: snapshot.exitCode } : {}),
      ...(top ? { current: { file: top.file, line: top.line, func: top.func } } : {}),
      frames: snapshot.frames,
      selectedFrame: snapshot.selectedFrame,
      variables: snapshot.variables,
      watch,
      breakpoints: entry.session.getBreakpoints(),
      output: snapshot.output
    };
  }
}