/**
 * "hjälp"/"help" command text: supported precision input and constraints. Registered by the
 * 2D viewport (not here) to avoid an import cycle with src/ui/commandLine.
 */
const WORDS = new Set(['help', 'hjälp', 'hjalp', '?']);
export const HELP_KEYS = ['canvas.help.input', 'canvas.help.options', 'canvas.help.keys', 'canvas.help.grips', 'canvas.help.constraints', 'canvas.help.notSupported'];
export const isHelpCommand = (input: string): boolean => WORDS.has(input.trim().toLowerCase());
