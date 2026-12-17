/// <reference types="vite/client" />
import type { CppLearnerApi } from '@shared/ipc-contracts';

declare global {
  interface Window {
    api: CppLearnerApi;
  }
}

export {};