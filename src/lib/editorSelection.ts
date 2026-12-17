// Реестр выделенного кода из редактора Monaco для контекстного «Объясни».

let selectionProvider: (() => string) | null = null;

export function setEditorSelectionProvider(provider: (() => string) | null): void {
  selectionProvider = provider;
}

export function getSelectedEditorCode(): string {
  try {
    return selectionProvider?.() ?? '';
  } catch {
    return '';
  }
}
