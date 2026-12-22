import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import Dexie, { Table } from 'dexie';
import type { Landmark } from '../services/handTracking';
import { allocateImportKeys, isValidBackupPayload, type BackupSign } from '../services/backup';
import { PERSONAL_LANGUAGE_CODE } from '../data/signLanguages';

// Types
export interface SignSample {
  id: string;
  signId: string;
  landmarks: Landmark[][];
  timestamp: number;
  duration: number;
}

export interface Sign {
  id: string;
  label: string;
  meaning: string;
  category: string;
  languageCode?: string;
  samples: SignSample[];
  createdAt: number;
  updatedAt: number;
  sampleCount: number;
}

export interface SignStoreState {
  signs: Sign[];
  isLoading: boolean;
  error: string | null;

  // Actions
  loadSigns: () => Promise<void>;
  createSign: (
    label: string,
    meaning: string,
    category: string,
    languageCode?: string
  ) => Promise<Sign>;
  updateSign: (id: string, updates: Partial<Sign>) => Promise<void>;
  deleteSign: (id: string) => Promise<void>;
  addSample: (signId: string, landmarks: Landmark[][], duration: number) => Promise<void>;
  deleteSample: (signId: string, sampleId: string) => Promise<void>;
  getSign: (id: string) => Sign | undefined;
  searchSigns: (query: string) => Sign[];
}

// Dexie database
export class SignDatabase extends Dexie {
  signs!: Table<Sign>;
  samples!: Table<SignSample>;

  constructor() {
    super('SignalDB');
    this.version(1).stores({
      signs: 'id, label, meaning, category, createdAt, updatedAt',
      samples: 'id, signId, timestamp',
    });
  }
}

export const signalDB = new SignDatabase();
const db = signalDB;

// Read the actual keys in the write transaction, including changes made by another tab.
// A colliding import must never overwrite an existing example or attach to a different sign.
export async function importPersonalSigns(incoming: BackupSign[], prefix: string) {
  if (!isValidBackupPayload({ signs: incoming })) throw new Error('Invalid sign library');
  if (!incoming.length) return;
  await db.transaction('rw', db.signs, db.samples, async () => {
    const signs = allocateImportKeys(incoming, await db.signs.toCollection().primaryKeys(),
      await db.samples.toCollection().primaryKeys(), prefix);
    const rows: Sign[] = signs.map(({ id, label, meaning, category, languageCode, createdAt, updatedAt, samples }) =>
      ({ id, label, meaning, category, languageCode, createdAt, updatedAt, samples: [], sampleCount: samples.length }));
    const samples: SignSample[] = signs.flatMap(sign => sign.samples.map(
      ({ id, signId, duration, timestamp, landmarks }) => ({
        id, signId, duration, timestamp, landmarks: landmarks.map(frame => frame.map(point =>
          Array.isArray(point) ? { x: point[0], y: point[1], z: point[2] } : { x: point.x, y: point.y, z: point.z }
        )),
      })
    ));
    await db.signs.bulkAdd(rows);
    if (samples.length) await db.samples.bulkAdd(samples);
  });
}

// Store
export const useSignStore = create<SignStoreState>()(
  persist(
    (set, get) => ({
      signs: [],
      isLoading: false,
      error: null,

      loadSigns: async () => {
        set({ isLoading: true, error: null });
        try {
          const [storedSigns, rawSamples] = await Promise.all([
            db.signs.orderBy('updatedAt').reverse().toArray(),
            db.samples.orderBy('timestamp').toArray(),
          ]);
          const storedSamples: SignSample[] = rawSamples.map((sample) => ({
            ...sample,
            landmarks: sample.landmarks.map((frame) =>
              frame.map((point) =>
                Array.isArray(point) ? { x: point[0], y: point[1], z: point[2] } : point
              )
            ),
          }));
          const samplesBySign = new Map<string, SignSample[]>();
          storedSamples.forEach((sample) => {
            const samples = samplesBySign.get(sample.signId) || [];
            samples.push(sample);
            samplesBySign.set(sample.signId, samples);
          });
          const signs = storedSigns.map((sign) => {
            const samples = samplesBySign.get(sign.id) || [];
            return { ...sign, samples, sampleCount: samples.length };
          });
          set({ signs, isLoading: false });
        } catch (error) {
          set({ error: 'Failed to load signs', isLoading: false });
        }
      },

      createSign: async (
        label: string,
        meaning: string,
        category: string,
        languageCode = PERSONAL_LANGUAGE_CODE
      ) => {
        const now = Date.now();
        const newSign: Sign = {
          id: crypto.randomUUID(),
          label: label.trim(),
          meaning: meaning.trim(),
          category: category.trim() || 'general',
          languageCode,
          samples: [],
          createdAt: now,
          updatedAt: now,
          sampleCount: 0,
        };

        try {
          await db.signs.add(newSign);
          set((state) => ({ signs: [newSign, ...state.signs] }));
          return newSign;
        } catch (error) {
          throw new Error('Failed to create sign');
        }
      },

      updateSign: async (id: string, updates: Partial<Sign>) => {
        try {
          await db.signs.update(id, { ...updates, updatedAt: Date.now() });
          set((state) => ({
            signs: state.signs.map((s) =>
              s.id === id ? { ...s, ...updates, updatedAt: Date.now() } : s
            ),
          }));
        } catch (error) {
          throw new Error('Failed to update sign');
        }
      },

      deleteSign: async (id: string) => {
        try {
          await db.transaction('rw', db.signs, db.samples, async () => {
            await db.signs.delete(id);
            await db.samples.where('signId').equals(id).delete();
          });
          set((state) => ({ signs: state.signs.filter((s) => s.id !== id) }));
        } catch (error) {
          throw new Error('Failed to delete sign');
        }
      },

      addSample: async (signId: string, landmarks: Landmark[][], duration: number) => {
        const newSample: SignSample = {
          id: crypto.randomUUID(),
          signId,
          landmarks,
          timestamp: Date.now(),
          duration,
        };

        try {
          await db.transaction('rw', db.signs, db.samples, async () => {
            if (!(await db.signs.get(signId))) throw new Error('Sign not found');
            const first = await db.samples.where('signId').equals(signId).first();
            if (first && first.landmarks[0].length !== landmarks[0].length) throw new Error('Hand count changed');
            await db.samples.add(newSample);
            await db.signs.update(signId, {
              sampleCount: await db.samples.where('signId').equals(signId).count(),
              updatedAt: Date.now(),
            });
          });
          set((state) => ({
            signs: state.signs.map((s) =>
              s.id === signId
                ? {
                    ...s,
                    samples: [...s.samples, newSample],
                    sampleCount: s.sampleCount + 1,
                    updatedAt: Date.now(),
                  }
                : s
            ),
          }));
        } catch (error) {
          throw new Error('Failed to add sample');
        }
      },

      deleteSample: async (signId: string, sampleId: string) => {
        try {
          let count = 0;
          await db.transaction('rw', db.signs, db.samples, async () => {
            if ((await db.samples.get(sampleId))?.signId !== signId) throw new Error('Sample not found');
            await db.samples.delete(sampleId);
            count = await db.samples.where('signId').equals(signId).count();
            await db.signs.update(signId, { sampleCount: count, updatedAt: Date.now() });
          });
          set((state) => ({
            signs: state.signs.map((s) =>
              s.id === signId
                ? {
                    ...s,
                    samples: s.samples.filter((sample) => sample.id !== sampleId),
                    sampleCount: count,
                    updatedAt: Date.now(),
                  }
                : s
            ),
          }));
        } catch (error) {
          throw new Error('Failed to delete sample');
        }
      },

      getSign: (id: string) => {
        return get().signs.find((s) => s.id === id);
      },

      searchSigns: (query: string) => {
        const lowerQuery = query.toLowerCase();
        return get().signs.filter(
          (s) =>
            s.label.toLowerCase().includes(lowerQuery) ||
            s.meaning.toLowerCase().includes(lowerQuery) ||
            s.category.toLowerCase().includes(lowerQuery)
        );
      },
    }),
    {
      name: 'signal-signs-storage',
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        // Landmark sequences live in IndexedDB; do not duplicate them in quota-limited localStorage.
        signs: state.signs.map(({ samples: _samples, ...sign }) => ({ ...sign, samples: [] })),
      }),
    }
  )
);

// Initialize database on load
if (typeof window !== 'undefined') {
  db.open().catch(console.error);
}
