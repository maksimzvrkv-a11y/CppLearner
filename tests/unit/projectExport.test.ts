import { describe, expect, it } from 'vitest';
import {
  buildExportFiles,
  cppFiles,
  generateCmakeLists,
  generateReadme,
  hasCmakeFile,
  hasModuleFiles
} from '../../electron/toolchain/projectExport';
import type { ProjectFileInput } from '@shared/domain';

const single: ProjectFileInput[] = [{ name: 'main.cpp', content: 'int main(){return 0;}' }];

const multi: ProjectFileInput[] = [
  { name: 'main.cpp', content: '#include "math.hpp"\nint main(){return add(1,2);}' },
  { name: 'math.hpp', content: 'int add(int,int);' },
  { name: 'math.cpp', content: '#include "math.hpp"\nint add(int a,int b){return a+b;}' }
];

const moduleProj: ProjectFileInput[] = [
  { name: 'main.cpp', content: 'import math;\nint main(){return add(1,2);}' },
  { name: 'math.ixx', content: 'export module math;\nexport int add(int a,int b){return a+b;}' }
];

const withCmake: ProjectFileInput[] = [
  { name: 'CMakeLists.txt', content: 'project(custom LANGUAGES CXX)\nadd_executable(app main.cpp)' },
  { name: 'main.cpp', content: 'int main(){return 0;}' }
];

describe('Генератор CMakeLists.txt', () => {
  it('генерирует CMake для однофайлового проекта с целью main', () => {
    const cmake = generateCmakeLists(single);
    expect(cmake).toContain('add_executable(main main.cpp)');
    expect(cmake).toContain('CMAKE_CXX_STANDARD 23');
    expect(cmake).toContain('cmake_minimum_required(VERSION 3.28)');
  });

  it('генерирует CMake для многофайлового проекта: цель из cpp + заголовочные файлы', () => {
    const cmake = generateCmakeLists(multi);
    expect(cmake).toContain('add_executable(main main.cpp math.cpp)');
    expect(cmake).toContain('target_sources(main PRIVATE math.hpp)');
  });

  it('добавляет FILE_SET CXX_MODULES для интерфейсных единиц', () => {
    const cmake = generateCmakeLists(moduleProj);
    expect(cmake).toContain('FILE_SET CXX_MODULES FILES math.ixx');
    expect(cmake).toContain('add_executable(main main.cpp)');
  });

  it('не трогает существующий CMakeLists.txt', () => {
    expect(generateCmakeLists(withCmake)).toContain('add_executable(app main.cpp)');
    expect(generateCmakeLists(withCmake)).not.toContain('add_executable(main');
  });
});

describe('Генератор README.md', () => {
  it('описывает сборку g++ для однофайлового проекта', () => {
    const readme = generateReadme({ projectName: 'echo', files: single });
    expect(readme).toContain('# echo');
    expect(readme).toContain('g++ -std=c++23');
    expect(readme).toContain('- main.cpp');
    expect(readme).toContain('CppLearner');
  });

  it('для проекта с модулями рекомендует CMake', () => {
    const readme = generateReadme({ projectName: 'math-module', files: moduleProj });
    expect(readme).toContain('CMake');
    expect(readme).toContain('.ixx/.cppm');
  });

  it('для проекта с CMake описывает сборку cmake -S . -B build', () => {
    const readme = generateReadme({ projectName: 'custom', files: withCmake });
    expect(readme).toContain('cmake -S . -B build');
    expect(readme).toContain('CMakeLists.txt');
  });
});

describe('buildExportFiles', () => {
  it('добавляет CMakeLists.txt и README.md, не дублирует существующий CMake', () => {
    const files = buildExportFiles({ projectName: 'single', files: single });
    expect(files.filter((f) => f.name === 'CMakeLists.txt')).toHaveLength(1);
    expect(files.filter((f) => f.name === 'README.md')).toHaveLength(1);
    expect(files).toHaveLength(3);

    const withCmakeExport = buildExportFiles({ projectName: 'custom', files: withCmake });
    expect(withCmakeExport.filter((f) => f.name === 'CMakeLists.txt')).toHaveLength(1);
    expect(withCmakeExport.filter((f) => f.name === 'README.md')).toHaveLength(1);
    expect(withCmakeExport).toHaveLength(3);
  });
});

describe('Вспомогательные проверки', () => {
  it('определяет CMake и модули', () => {
    expect(hasCmakeFile(withCmake)).toBe(true);
    expect(hasCmakeFile(single)).toBe(false);
    expect(hasModuleFiles(moduleProj)).toBe(true);
    expect(hasModuleFiles(multi)).toBe(false);
  });

  it('сортирует cpp-файлы, main.cpp первым', () => {
    expect(cppFiles(multi).map((f) => f.name)).toEqual(['main.cpp', 'math.cpp']);
  });
});