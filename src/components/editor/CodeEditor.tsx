import React, { useEffect, useRef } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';
import type { Diagnostic, ResolvedTheme } from '@shared/domain';
import { monaco } from '../../lib/monacoSetup';
import { setEditorSelectionProvider } from '../../lib/editorSelection';

/** Имя темы Monaco для каждой схемы интерфейса. */
const MONACO_THEME: Record<ResolvedTheme, string> = {
  dark: 'cpplearner-dark',
  light: 'cpplearner-light',
  nord: 'cpplearner-nord',
  dracula: 'cpplearner-dracula',
  monokai: 'cpplearner-monokai',
  forest: 'cpplearner-forest'
};

interface CodeEditorProps {
  value: string;
  onChange: (value: string) => void;
  theme: ResolvedTheme;
  /** Язык Monaco: cpp для C++, plaintext для CMakeLists.txt. */
  language?: string;
  diagnostics: Diagnostic[];
  onRun: () => void;
  onRunTests: () => void;
  breakpoints: number[];
  onToggleBreakpoint: (line: number) => void;
  debugLine: number | null;
  /** Пользователь набирает код (для состояния «sleep» пиксельного компаньона). */
  onTyping?: () => void;
}

export function CodeEditor({
  value,
  onChange,
  theme,
  language = 'cpp',
  diagnostics,
  onRun,
  onRunTests,
  breakpoints,
  onToggleBreakpoint,
  debugLine,
  onTyping
}: CodeEditorProps): React.JSX.Element {
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const onRunRef = useRef(onRun);
  const onRunTestsRef = useRef(onRunTests);
  const onToggleBreakpointRef = useRef(onToggleBreakpoint);
  const onTypingRef = useRef(onTyping);
  const diagnosticsRef = useRef(diagnostics);
  const breakpointsRef = useRef(breakpoints);
  const debugLineRef = useRef(debugLine);
  const breakpointDecorationsRef = useRef<string[]>([]);
  const debugDecorationRef = useRef<string[]>([]);

  onRunRef.current = onRun;
  onRunTestsRef.current = onRunTests;
  onToggleBreakpointRef.current = onToggleBreakpoint;
  onTypingRef.current = onTyping;
  diagnosticsRef.current = diagnostics;
  breakpointsRef.current = breakpoints;
  debugLineRef.current = debugLine;

  useEffect(() => {
    return () => {
      setEditorSelectionProvider(null);
    };
  }, []);

  const applyMarkers = (): void => {
    const model = editorRef.current?.getModel();
    if (!model) return;
    const markers = diagnosticsRef.current
      .filter((d) => typeof d.line === 'number' && d.line > 0)
      .map((d) => ({
        startLineNumber: d.line as number,
        endLineNumber: d.line as number,
        startColumn: d.column ?? 1,
        endColumn: (d.column ?? 1) + 1,
        message: d.translated ? `${d.translated.headline}: ${d.message}` : d.message,
        severity:
          d.severity === 'warning'
            ? monaco.MarkerSeverity.Warning
            : d.severity === 'note'
              ? monaco.MarkerSeverity.Info
              : monaco.MarkerSeverity.Error,
        source: 'g++'
      }));
    monaco.editor.setModelMarkers(model, 'cpplearner', markers);
  };

  const applyDecorations = (): void => {
    const editor = editorRef.current;
    const model = editor?.getModel();
    if (!editor || !model) return;
    const lineCount = model.getLineCount();

    const breakpointDecorations = breakpointsRef.current
      .filter((line) => line >= 1 && line <= lineCount)
      .map((line) => ({
        range: new monaco.Range(line, 1, line, 1),
        options: {
          isWholeLine: false,
          glyphMarginClassName: 'bp-glyph',
          linesDecorationsClassName: 'bp-line-deco',
          stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges
        }
      }));
    breakpointDecorationsRef.current = editor.deltaDecorations(
      breakpointDecorationsRef.current,
      breakpointDecorations
    );

    if (debugLineRef.current === null) {
      debugDecorationRef.current = editor.deltaDecorations(debugDecorationRef.current, []);
    } else {
      const line = Math.min(Math.max(1, debugLineRef.current), lineCount);
      debugDecorationRef.current = editor.deltaDecorations(debugDecorationRef.current, [
        {
          range: new monaco.Range(line, 1, line, 1),
          options: {
            isWholeLine: true,
            className: 'debug-current-line',
            glyphMarginClassName: 'debug-current-glyph'
          }
        }
      ]);
      editor.revealLineInCenterIfOutsideViewport(line, monaco.editor.ScrollType.Smooth);
    }
  };

  const handleMount: OnMount = (editor) => {
    editorRef.current = editor;
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => onRunRef.current());
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.Enter, () =>
      onRunTestsRef.current()
    );
    editor.addCommand(monaco.KeyCode.F9, () => {
      const position = editor.getPosition();
      if (position) onToggleBreakpointRef.current(position.lineNumber);
    });
    // Клик по полю слева от номера строки (glyph margin) переключает точку останова.
    editor.onMouseDown((event) => {
      if (
        event.target.type === monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN &&
        event.target.position
      ) {
        onToggleBreakpointRef.current(event.target.position.lineNumber);
      }
    });
    // Набор кода пользователем (isFlush = программная замена значения, например при смене файла).
    editor.onDidChangeModelContent((event) => {
      if (!event.isFlush) onTypingRef.current?.();
    });
    // Выделенный фрагмент кода для контекстного «Объясни».
    setEditorSelectionProvider(() => {
      const model = editor.getModel();
      const selection = editor.getSelection();
      if (!model || !selection || selection.isEmpty()) return '';
      return model.getValueInRange(selection);
    });
    applyMarkers();
    applyDecorations();
  };

  useEffect(() => {
    applyMarkers();
  }, [diagnostics]);

  useEffect(() => {
    applyDecorations();
  }, [breakpoints, debugLine]);

  return (
    <Editor
      height="100%"
      language={language}
      theme={MONACO_THEME[theme] ?? 'cpplearner-dark'}
      value={value}
      onChange={(next) => onChange(next ?? '')}
      onMount={handleMount}
      loading={<div className="p-4 text-sm text-muted">Загрузка редактора Monaco…</div>}
      options={{
        fontSize: 14,
        fontFamily: "'JetBrains Mono', 'Cascadia Code', Consolas, 'DejaVu Sans Mono', monospace",
        fontLigatures: true,
        minimap: { enabled: false },
        glyphMargin: true,
        scrollBeyondLastLine: false,
        automaticLayout: true,
        tabSize: 4,
        insertSpaces: true,
        padding: { top: 12, bottom: 12 },
        lineNumbersMinChars: 3,
        smoothScrolling: true,
        cursorBlinking: 'smooth',
        renderLineHighlight: 'all',
        overviewRulerBorder: false,
        hideCursorInOverviewRuler: true,
        scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10 },
        wordWrap: 'off',
        fixedOverflowWidgets: true,
        quickSuggestions: false,
        suggestOnTriggerCharacters: false,
        acceptSuggestionOnEnter: 'off'
      }}
    />
  );
}