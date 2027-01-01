export type ItemCategory = 'key' | 'survival' | 'investigation' | 'utility' | 'story';

export interface InventoryItem {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly category: ItemCategory;
  readonly stackable: boolean;
  readonly maxStack: number;
}

export interface InventoryEntry {
  readonly itemId: string;
  readonly quantity: number;
}

export const ITEM_DATABASE: Readonly<Record<string, InventoryItem>> = Object.freeze({
  'station-note': {
    id: 'station-note', name: 'Catatan teknisi', description: 'Siaran terakhir tercatat pada 97.3 MHz.',
    category: 'investigation', stackable: false, maxStack: 1,
  },
  'tangled-cassette': {
    id: 'tangled-cassette', name: 'Kaset kusut', description: 'Label pudar: ECHO / UJI 04.',
    category: 'story', stackable: false, maxStack: 1,
  },
  'circuit-fuse': {
    id: 'circuit-fuse', name: 'Sekring keramik', description: 'Sekring 10A untuk panel genset.',
    category: 'key', stackable: false, maxStack: 1,
  },
  'facility-key': {
    id: 'facility-key', name: 'Kunci ruang kontrol', description: 'Kunci tua dari ruang arsip.',
    category: 'key', stackable: false, maxStack: 1,
  },
  'battery-cell': {
    id: 'battery-cell', name: 'Baterai senter', description: 'Sel baterai baru untuk senter.',
    category: 'survival', stackable: true, maxStack: 3,
  },
});

export class Inventory {
  private readonly contents = new Map<string, number>();

  constructor(readonly capacity = 12) {
    if (!Number.isInteger(capacity) || capacity < 1) {
      throw new RangeError('Inventory capacity must be a positive integer');
    }
  }

  get usedSlots(): number {
    return [...this.contents.keys()].length;
  }

  has(itemId: string): boolean {
    return this.contents.has(itemId);
  }

  quantity(itemId: string): number {
    return this.contents.get(itemId) ?? 0;
  }

  add(itemId: string, quantity = 1): boolean {
    const item = ITEM_DATABASE[itemId];
    if (!item || !Number.isInteger(quantity) || quantity < 1) return false;
    const current = this.quantity(itemId);
    if (!item.stackable && current > 0) return false;
    if (item.stackable && current + quantity > item.maxStack) return false;
    if (current === 0 && this.usedSlots >= this.capacity) return false;
    this.contents.set(itemId, current + quantity);
    return true;
  }

  remove(itemId: string, quantity = 1): boolean {
    const item = ITEM_DATABASE[itemId];
    const current = this.quantity(itemId);
    if (!item || item.category === 'key' || !Number.isInteger(quantity) || quantity < 1 || current < quantity) {
      return false;
    }
    if (current === quantity) this.contents.delete(itemId);
    else this.contents.set(itemId, current - quantity);
    return true;
  }

  list(category?: ItemCategory): readonly { readonly item: InventoryItem; readonly quantity: number }[] {
    return [...this.contents].flatMap(([itemId, quantity]) => {
      const item = ITEM_DATABASE[itemId];
      return item && (!category || item.category === category) ? [{ item, quantity }] : [];
    });
  }

  snapshot(): readonly InventoryEntry[] {
    return [...this.contents].map(([itemId, quantity]) => ({ itemId, quantity }));
  }

  restore(entries: readonly InventoryEntry[]): void {
    this.contents.clear();
    for (const entry of entries) {
      if (!this.add(entry.itemId, entry.quantity)) {
        throw new Error(`Invalid inventory save entry: ${entry.itemId}`);
      }
    }
  }
}
