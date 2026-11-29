/**
 * Current interactive-tool prompt (translated text) and active tool id, written by the 2D
 * viewport and read by the command line (BottomPanel) so it can show "Ange startpunkt" etc.
 */
import { create } from 'zustand';

interface ToolPromptState {
  prompt: string | null;
  setPrompt: (prompt: string | null) => void;
}

export const useToolPrompt = create<ToolPromptState>((set, get) => ({
  prompt: null,
  setPrompt: (prompt) => {
    if (get().prompt !== prompt) set({ prompt });
  },
}));
