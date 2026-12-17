import * as monaco from 'monaco-editor';
import { loader } from '@monaco-editor/react';
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';

declare global {
  interface Window {
    MonacoEnvironment?: monaco.Environment;
  }
}

// Локальный воркер Monaco — редактор работает полностью офлайн, без CDN.
window.MonacoEnvironment = {
  getWorker: () => new EditorWorker()
};

loader.config({ monaco });

monaco.editor.defineTheme('cpplearner-dark', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '6e7f96', fontStyle: 'italic' },
    { token: 'keyword', foreground: 'c792ea' },
    { token: 'keyword.control', foreground: 'c792ea' },
    { token: 'string', foreground: '9ece6a' },
    { token: 'number', foreground: 'ff9e64' },
    { token: 'type', foreground: '7aa2f7' },
    { token: 'identifier', foreground: 'dbe4f0' },
    { token: 'preprocessor', foreground: 'e0af68' },
    { token: 'operator', foreground: '89ddff' },
    { token: 'delimiter', foreground: 'a9b1d6' }
  ],
  colors: {
    'editor.background': '#101722',
    'editor.foreground': '#dbe4f0',
    'editor.lineHighlightBackground': '#18202f',
    'editorLineNumber.foreground': '#46556d',
    'editorLineNumber.activeForeground': '#9db2d0',
    'editorCursor.foreground': '#58a6ff',
    'editor.selectionBackground': '#27456b',
    'editorIndentGuide.background1': '#1f2a3c',
    'editorIndentGuide.activeBackground1': '#33445f',
    'editorWidget.background': '#0f1622',
    'editorWidget.border': '#273144',
    'editorSuggestWidget.background': '#0f1622',
    'editorError.foreground': '#f87171',
    'editorWarning.foreground': '#fbbf24',
    'scrollbarSlider.background': '#27314480',
    'scrollbarSlider.hoverBackground': '#3a4a66aa'
  }
});

monaco.editor.defineTheme('cpplearner-light', {
  base: 'vs',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '6b7280', fontStyle: 'italic' },
    { token: 'keyword', foreground: '7c3aed' },
    { token: 'keyword.control', foreground: '7c3aed' },
    { token: 'string', foreground: '15803d' },
    { token: 'number', foreground: 'c2410c' },
    { token: 'type', foreground: '1d4ed8' },
    { token: 'identifier', foreground: '111827' },
    { token: 'preprocessor', foreground: 'a16207' },
    { token: 'operator', foreground: '0369a1' },
    { token: 'delimiter', foreground: '334155' }
  ],
  colors: {
    'editor.background': '#ffffff',
    'editor.foreground': '#111827',
    'editor.lineHighlightBackground': '#f1f5f9',
    'editorLineNumber.foreground': '#94a3b8',
    'editorLineNumber.activeForeground': '#334155',
    'editorCursor.foreground': '#2563eb',
    'editor.selectionBackground': '#bfdbfe',
    'editorIndentGuide.background1': '#e2e8f0',
    'editorIndentGuide.activeBackground1': '#cbd5e1'
  }
});

// --- Цветные темы для разработчиков (Nord / Dracula / Monokai / Forest) ---
// Синхронизированы с CSS-переменными в src/index.css: фон редактора, подсветка
// синтаксиса и виджеты (подсказки, ошибки, скроллбар) гармонируют с интерфейсом.

monaco.editor.defineTheme('cpplearner-nord', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '616e88', fontStyle: 'italic' },
    { token: 'keyword', foreground: '81a1c1' },
    { token: 'keyword.control', foreground: '81a1c1' },
    { token: 'string', foreground: 'a3be8c' },
    { token: 'number', foreground: 'b48ead' },
    { token: 'type', foreground: '8fbcbb' },
    { token: 'identifier', foreground: 'd8dee9' },
    { token: 'preprocessor', foreground: 'ebcb8b' },
    { token: 'operator', foreground: '88c0d0' },
    { token: 'delimiter', foreground: 'd8dee9' }
  ],
  colors: {
    'editor.background': '#2e3440',
    'editor.foreground': '#d8dee9',
    'editor.lineHighlightBackground': '#3b4252',
    'editorLineNumber.foreground': '#4c566a',
    'editorLineNumber.activeForeground': '#d8dee9',
    'editorCursor.foreground': '#88c0d0',
    'editor.selectionBackground': '#4c566a',
    'editorIndentGuide.background1': '#3b4252',
    'editorIndentGuide.activeBackground1': '#616e88',
    'editorWidget.background': '#2e3440',
    'editorWidget.border': '#4c566a',
    'editorSuggestWidget.background': '#2e3440',
    'editorError.foreground': '#bf616a',
    'editorWarning.foreground': '#ebcb8b',
    'scrollbarSlider.background': '#4c566a80',
    'scrollbarSlider.hoverBackground': '#616e88aa'
  }
});

monaco.editor.defineTheme('cpplearner-dracula', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '6272a4', fontStyle: 'italic' },
    { token: 'keyword', foreground: 'ff79c6' },
    { token: 'keyword.control', foreground: 'ff79c6' },
    { token: 'string', foreground: 'f1fa8c' },
    { token: 'number', foreground: 'bd93f9' },
    { token: 'type', foreground: '8be9fd' },
    { token: 'identifier', foreground: 'f8f8f2' },
    { token: 'preprocessor', foreground: 'ffb86c' },
    { token: 'operator', foreground: 'ff79c6' },
    { token: 'delimiter', foreground: 'f8f8f2' }
  ],
  colors: {
    'editor.background': '#282a36',
    'editor.foreground': '#f8f8f2',
    'editor.lineHighlightBackground': '#343746',
    'editorLineNumber.foreground': '#6272a4',
    'editorLineNumber.activeForeground': '#f8f8f2',
    'editorCursor.foreground': '#f8f8f2',
    'editor.selectionBackground': '#44475a',
    'editorIndentGuide.background1': '#343746',
    'editorIndentGuide.activeBackground1': '#6272a4',
    'editorWidget.background': '#282a36',
    'editorWidget.border': '#44475a',
    'editorSuggestWidget.background': '#282a36',
    'editorError.foreground': '#ff5555',
    'editorWarning.foreground': '#f1fa8c',
    'scrollbarSlider.background': '#44475a80',
    'scrollbarSlider.hoverBackground': '#6272a4aa'
  }
});

monaco.editor.defineTheme('cpplearner-monokai', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '75715e', fontStyle: 'italic' },
    { token: 'keyword', foreground: 'f92672' },
    { token: 'keyword.control', foreground: 'f92672' },
    { token: 'string', foreground: 'e6db74' },
    { token: 'number', foreground: 'ae81ff' },
    { token: 'type', foreground: '66d9ef' },
    { token: 'identifier', foreground: 'f8f8f2' },
    { token: 'preprocessor', foreground: 'fd971f' },
    { token: 'operator', foreground: 'f92672' },
    { token: 'delimiter', foreground: 'f8f8f2' }
  ],
  colors: {
    'editor.background': '#272822',
    'editor.foreground': '#f8f8f2',
    'editor.lineHighlightBackground': '#3e3d32',
    'editorLineNumber.foreground': '#75715e',
    'editorLineNumber.activeForeground': '#f8f8f2',
    'editorCursor.foreground': '#f8f8f0',
    'editor.selectionBackground': '#49483e',
    'editorIndentGuide.background1': '#3e3d32',
    'editorIndentGuide.activeBackground1': '#75715e',
    'editorWidget.background': '#272822',
    'editorWidget.border': '#49483e',
    'editorSuggestWidget.background': '#272822',
    'editorError.foreground': '#f92672',
    'editorWarning.foreground': '#e6db74',
    'scrollbarSlider.background': '#49483e80',
    'scrollbarSlider.hoverBackground': '#75715eaa'
  }
});

monaco.editor.defineTheme('cpplearner-forest', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '4f7a5f', fontStyle: 'italic' },
    { token: 'keyword', foreground: '5eead4' },
    { token: 'keyword.control', foreground: '5eead4' },
    { token: 'string', foreground: 'a7f3d0' },
    { token: 'number', foreground: 'fbbf24' },
    { token: 'type', foreground: '86efac' },
    { token: 'identifier', foreground: 'd6e8d9' },
    { token: 'preprocessor', foreground: 'fcd34d' },
    { token: 'operator', foreground: '34d399' },
    { token: 'delimiter', foreground: 'd6e8d9' }
  ],
  colors: {
    'editor.background': '#12251c',
    'editor.foreground': '#d6e8d9',
    'editor.lineHighlightBackground': '#1b362a',
    'editorLineNumber.foreground': '#3d5c49',
    'editorLineNumber.activeForeground': '#8fb99a',
    'editorCursor.foreground': '#34d399',
    'editor.selectionBackground': '#235443',
    'editorIndentGuide.background1': '#1f3d30',
    'editorIndentGuide.activeBackground1': '#356148',
    'editorWidget.background': '#12251c',
    'editorWidget.border': '#2a4a3a',
    'editorSuggestWidget.background': '#12251c',
    'editorError.foreground': '#f87171',
    'editorWarning.foreground': '#fbbf24',
    'scrollbarSlider.background': '#2a4a3a80',
    'scrollbarSlider.hoverBackground': '#3d5c49aa'
  }
});

export { monaco };