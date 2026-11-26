import { getSizeOptions, SCHOOLS } from './schools';
import type { InventorySkuItem, School, StudentGender, UniformItem } from '../types/uniform';

export function slugPart(input: string): string {
  return input
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '')
    .slice(0, 6);
}

export function extractShortSizeCode(sizeLabel: string): string {
  const m = sizeLabel.match(/(?:Size|Age)\s*([0-9]+)|^([A-Za-z]+)/i);
  if (m) {
    return (m[1] || m[2] || 'STD').toUpperCase().slice(0, 5);
  }
  return slugPart(sizeLabel) || 'STD';
}

export function buildSkuCode(
  schoolId: string,
  gender: StudentGender,
  itemId: string,
  sizeLabel: string
): string {
  const sch = slugPart(schoolId).slice(0, 5);
  const g = gender === 'Boys' ? 'B' : 'G';
  const it = slugPart(itemId).slice(0, 5);
  const sz = extractShortSizeCode(sizeLabel);
  return `BUC-${sch}-${g}-${it}-${sz}`;
}

export function buildNumericBarcode(
  schoolNumber: number,
  gender: StudentGender,
  itemIdx: number,
  sizeIdx: number
): string {
  const s = String(schoolNumber).padStart(2, '0');
  const g = gender === 'Boys' ? '1' : '2';
  const i = String(itemIdx + 1).padStart(2, '0');
  const z = String(sizeIdx + 1).padStart(2, '0');
  const body = `616${s}${g}${i}${z}`.padEnd(12, '0').slice(0, 12);
  let sum = 0;
  for (let idx = 0; idx < 12; idx++) {
    const digit = Number(body[idx]);
    sum += idx % 2 === 0 ? digit : digit * 3;
  }
  const checkDigit = (10 - (sum % 10)) % 10;
  return `${body}${checkDigit}`;
}

export function generateInitialInventorySeed(): InventorySkuItem[] {
  const nowIso = new Date().toISOString();
  const list: InventorySkuItem[] = [];

  for (const school of SCHOOLS) {
    const genders: Array<{ gender: StudentGender; kit: UniformItem[] }> = [
      { gender: 'Boys', kit: school.boysKit },
      { gender: 'Girls', kit: school.girlsKit },
    ];
    for (const { gender, kit } of genders) {
      kit.forEach((it, itemIdx) => {
        const sizes = getSizeOptions(it.sizeType);
        sizes.forEach((sz, sizeIdx) => {
          const sku = buildSkuCode(school.id, gender, it.id, sz);
          const barcode = buildNumericBarcode(school.number, gender, itemIdx, sizeIdx);
          const baseStock =
            sizeIdx >= 2 && sizeIdx <= Math.max(2, sizes.length - 3) ? 18 : 11;
          list.push({
            sku,
            barcode,
            schoolId: school.id,
            schoolName: school.name,
            gender,
            itemId: it.id,
            itemName: it.name,
            category: it.category,
            size: sz,
            unitPriceKes: it.priceKes,
            stockQty: baseStock,
            reorderLevel: 4,
            updatedAt: nowIso,
          });
        });
      });
    }
  }
  return list;
}

export function findSchoolById(schoolId: string): School | undefined {
  return SCHOOLS.find((s) => s.id === schoolId);
}
