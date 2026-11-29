import { DEFAULT_LAYERS } from '@/domain/factory';
import type { Layer } from '@/domain/schema';

/** Built-in layers show a translated name while the stored name is still the factory default; renamed layers keep theirs. */
export function layerName(layer: Pick<Layer, 'id' | 'name'>, t: (key: string) => string): string {
  const def = DEFAULT_LAYERS.find((l) => l.id === layer.id);
  return def && def.name === layer.name ? t(`layer.${layer.id}`) : layer.name;
}
