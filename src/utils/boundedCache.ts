/**
 * Boyut sınırlı, süre (TTL) farkındalıklı LRU önbellek.
 *
 * `Map` ile aynı temel API'yi (get/set/delete/has/size) sunar, böylece mevcut
 * önbellekler minimum değişiklikle buna geçirilebilir. Farkları:
 *  - `maxEntries` aşıldığında en uzun süredir kullanılmayan kayıt silinir.
 *  - `getExpiresAt` verilmişse süresi dolan kayıtlar okunurken otomatik silinir
 *    ve `set` sırasında periyodik olarak süpürülür.
 */
export interface BoundedCacheOptions<V> {
  maxEntries: number;
  /** Kaydın geçerlilik bitiş zamanını (epoch ms) döndürür. */
  getExpiresAt?: (value: V) => number;
  /** Test edilebilirlik için saat kaynağı. */
  now?: () => number;
}

export class BoundedCache<K, V> {
  private readonly store = new Map<K, V>();
  private readonly maxEntries: number;
  private readonly getExpiresAt?: (value: V) => number;
  private readonly now: () => number;
  private writesSinceSweep = 0;

  constructor(options: BoundedCacheOptions<V>) {
    if (!Number.isInteger(options.maxEntries) || options.maxEntries < 1) {
      throw new RangeError('maxEntries pozitif bir tam sayı olmalı.');
    }
    this.maxEntries = options.maxEntries;
    this.getExpiresAt = options.getExpiresAt;
    this.now = options.now ?? Date.now;
  }

  get size(): number {
    return this.store.size;
  }

  private isExpired(value: V): boolean {
    return this.getExpiresAt ? this.getExpiresAt(value) <= this.now() : false;
  }

  get(key: K): V | undefined {
    const value = this.store.get(key);
    if (value === undefined) return undefined;
    if (this.isExpired(value)) {
      this.store.delete(key);
      return undefined;
    }
    // LRU: erişilen kaydı sona taşı.
    this.store.delete(key);
    this.store.set(key, value);
    return value;
  }

  has(key: K): boolean {
    return this.get(key) !== undefined;
  }

  set(key: K, value: V): this {
    if (this.store.has(key)) this.store.delete(key);
    this.store.set(key, value);

    this.writesSinceSweep += 1;
    if (this.getExpiresAt && this.writesSinceSweep >= 50) {
      this.sweepExpired();
    }

    while (this.store.size > this.maxEntries) {
      const oldestKey = this.store.keys().next().value as K;
      this.store.delete(oldestKey);
    }
    return this;
  }

  delete(key: K): boolean {
    return this.store.delete(key);
  }

  /** Süresi dolmamış kayıtları eskiden yeniye doğru döndürür. */
  *entries(): IterableIterator<[K, V]> {
    for (const [key, value] of [...this.store]) {
      if (!this.isExpired(value)) yield [key, value];
    }
  }

  clear(): void {
    this.store.clear();
  }

  /** Süresi dolmuş tüm kayıtları siler. */
  sweepExpired(): void {
    this.writesSinceSweep = 0;
    if (!this.getExpiresAt) return;
    for (const [key, value] of this.store) {
      if (this.isExpired(value)) this.store.delete(key);
    }
  }
}
