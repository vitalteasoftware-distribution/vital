import { EntityManager } from 'typeorm';
import { Claim, ClaimLine } from './claim.entities';
import { nextDocNo } from '../numbering/numbering';
import { today } from '../../common/qty';

/** Creates a claim for stock that was dispatched but did not arrive (SRS FR-6.4.5). */
export async function createShortageClaim(
  m: EntityManager,
  input: {
    distributorId: string;
    depotId: string;
    dispatchId: string;
    invoiceNo: string;
    userId: string;
    note?: string | null;
    lines: Array<{ productId: string; batchId: string; qtyInner: number; amount: number }>;
  },
) {
  const claimedAmount = input.lines.reduce((a, l) => a + l.amount, 0);
  const claim = await m.getRepository(Claim).save(
    m.getRepository(Claim).create({
      claimNo: await nextDocNo(m, 'CLM'),
      type: 'dispatch_shortage',
      distributorId: input.distributorId,
      depotId: input.depotId,
      status: 'submitted',
      claimDate: today(),
      claimedAmount,
      refType: 'dispatch',
      refId: input.dispatchId,
      note: input.note ?? `Short received against ${input.invoiceNo}`,
      statusHistory: [{ status: 'submitted', at: new Date().toISOString(), by: input.userId }],
      createdBy: input.userId,
    }),
  );
  await m.getRepository(ClaimLine).insert(
    input.lines.map((l) => ({ claimId: claim.id, productId: l.productId, batchId: l.batchId, qtyInner: l.qtyInner, reason: 'shortage', amount: l.amount })),
  );
  return claim;
}
