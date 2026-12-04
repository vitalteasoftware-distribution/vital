import { Column, Entity, EntityManager, PrimaryColumn } from 'typeorm';

/** Running document numbers per type and year, e.g. INV-2026-000123. */
@Entity('doc_sequences')
export class DocSequence {
  @PrimaryColumn({ type: 'varchar', length: 10 }) prefix: string;
  @PrimaryColumn({ type: 'int' }) year: number;
  @Column({ type: 'int', default: 0 }) last: number;
}

export async function nextDocNo(m: EntityManager, prefix: string, date = new Date()): Promise<string> {
  const year = date.getFullYear();
  const [{ last }] = await m.query(
    `INSERT INTO doc_sequences (prefix, year, last) VALUES ($1, $2, 1)
     ON CONFLICT (prefix, year) DO UPDATE SET last = doc_sequences.last + 1 RETURNING last`,
    [prefix, year],
  );
  return `${prefix}-${year}-${String(last).padStart(6, '0')}`;
}
