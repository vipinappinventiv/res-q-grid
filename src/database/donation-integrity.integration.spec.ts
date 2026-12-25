import { randomUUID } from 'node:crypto';
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres, { type Sql } from 'postgres';

/**
 * Constraints and triggers of migration 0009. Finalized verifications cannot be
 * deleted, so this suite uses a scratch database on the DATABASE_URL server and
 * drops it afterwards. It never writes to the DATABASE_URL database.
 */
const DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgresql://resqgrid:resqgrid@localhost:5432/resqgrid';
const MIGRATIONS = resolve(__dirname, '../../drizzle');

const IDS = {
  user: '2a000000-0000-4000-8000-000000000001',
  eventActorUser: '2a000000-0000-4000-8000-000000000002',
  donor: '2a000000-0000-4000-8000-000000000011',
  ngo: '2a000000-0000-4000-8000-000000000012',
  center: '2a000000-0000-4000-8000-000000000013',
  otherNgo: '2a000000-0000-4000-8000-000000000014',
  otherCenter: '2a000000-0000-4000-8000-000000000015',
  eventActorOrg: '2a000000-0000-4000-8000-000000000016',
  donorLocation: '2a000000-0000-4000-8000-000000000021',
  ngoLocation: '2a000000-0000-4000-8000-000000000022',
  centerLocation: '2a000000-0000-4000-8000-000000000023',
  otherNgoLocation: '2a000000-0000-4000-8000-000000000024',
  otherCenterLocation: '2a000000-0000-4000-8000-000000000025',
  centerSecondLocation: '2a000000-0000-4000-8000-000000000026',
} as const;

type Category = 'FOOD' | 'CLOTHING' | 'PUJA';
type Outcome = 'FULLY_ACCEPTED' | 'PARTIALLY_ACCEPTED' | 'REJECTED';
type Source = { requestId?: string; dropoffId?: string };
type Item = { unit?: string; quantity?: string };

const STATUS_FOR: Record<Outcome, string> = {
  FULLY_ACCEPTED: 'COMPLETED',
  PARTIALLY_ACCEPTED: 'PARTIALLY_ACCEPTED',
  REJECTED: 'REJECTED',
};
const DONATION_STATUSES = [
  'PUBLISHED',
  'IN_PROGRESS',
  'COMPLETED',
  'PARTIALLY_ACCEPTED',
  'REJECTED',
  'CANCELLED',
  'EXPIRED',
];
const DETAIL_TABLES = {
  FOOD: 'donation_food_details',
  CLOTHING: 'donation_clothing_items',
  PUJA: 'donation_puja_details',
} as const;

/** Defaults: 10 PIECE, fully accepted, with a reason whenever it is not. */
type Line = {
  food?: string;
  clothing?: string;
  puja?: string;
  unit?: string;
  declared?: string;
  accepted?: string;
  reason?: string | null;
};

describe('Donation schema integrity (migration 0009)', () => {
  const databaseName = `resqgrid_donation_it_${Date.now()}`;
  let admin: Sql;
  let db: Sql;

  beforeAll(async () => {
    admin = postgres(DATABASE_URL, { max: 1, onnotice: () => {} });
    await admin.unsafe(`CREATE DATABASE "${databaseName}"`);
    const url = new URL(DATABASE_URL);
    url.pathname = `/${databaseName}`;

    await runMigrations(url.toString(), 8);
    db = postgres(url.toString(), { max: 6, onnotice: () => {} });
    await seedBeforeDonationMigration(db);
    await runMigrations(url.toString());
    await seedAfterDonationMigration(db);
  }, 60_000);

  afterAll(async () => {
    await db?.end({ timeout: 5 });
    await admin.unsafe(
      `DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`,
    );
    await admin.end({ timeout: 5 });
  }, 60_000);

  describe('receiving categories', () => {
    const categoriesOf = async (organizationId: string) => {
      const rows = await db<{ category: string }[]>`
        select category from organization_receiving_categories
        where organization_id = ${organizationId} order by category`;
      return rows.map((row) => row.category);
    };

    it('backfills each RECEIVE organization once, whatever its status', async () => {
      expect(await categoriesOf(IDS.ngo)).toEqual(['FOOD', 'CLOTHING', 'PUJA']);
      expect(await categoriesOf(IDS.center)).toEqual([
        'FOOD',
        'CLOTHING',
        'PUJA',
      ]);
      expect(await categoriesOf(IDS.donor)).toEqual([]);
    });

    it('adds them to a RECEIVE organization created later', async () => {
      expect(await categoriesOf(IDS.otherNgo)).toHaveLength(3);
      expect(await categoriesOf(IDS.eventActorOrg)).toEqual([]);
    });
  });

  describe('clothing quantity', () => {
    it.each(['PIECE', 'PAIR', 'SET'])(
      'requires a whole number of %s',
      async (unit) => {
        const donationId = await createDonation('CLOTHING');

        await expectViolation(
          insertClothing(db, donationId, { unit, quantity: '2.5' }),
          'donation_clothing_items_count_unit_whole_check',
        );
        await insertClothing(db, donationId, { unit, quantity: '3.000' });
      },
    );

    it('allows fractions of other units but never zero', async () => {
      const donationId = await createDonation('CLOTHING');

      await insertClothing(db, donationId, { unit: 'KG', quantity: '2.5' });
      await expectViolation(
        insertClothing(db, donationId, { quantity: '0' }),
        'donation_clothing_items_quantity_check',
      );
    });
  });

  it('refuses to delete a user or organization named by an event', async () => {
    const donationId = await createDonation('FOOD');
    await db`
      insert into donation_events (donation_id, event_type, actor_user_id, actor_organization_id)
      values (${donationId}, 'DONATION_PUBLISHED', ${IDS.eventActorUser}, ${IDS.eventActorOrg})`;

    await expectViolation(
      db`delete from users where id = ${IDS.eventActorUser}`,
      'donation_events_actor_user_id_users_id_fk',
    );
    await expectViolation(
      db`delete from organizations where id = ${IDS.eventActorOrg}`,
      'donation_events_actor_organization_id_organizations_id_fk',
    );
  });

  describe('cross-donation references', () => {
    it('rejects a request or drop-off belonging to another donation', async () => {
      const food = await createDonation('FOOD');
      const requestId = await insertRequest(await createDonation('FOOD'));
      const mine = await createDropoffDonation(1);
      const other = await createDropoffDonation(1);

      await expectViolation(
        insertVerification(db, food, { requestId }),
        'donation_verifications_request_donation_fk',
      );
      await expectViolation(
        insertVerification(db, mine.donationId, {
          dropoffId: other.dropoffId,
        }),
        'donation_verifications_dropoff_donation_fk',
      );
    });

    it('rejects a line for another donation', async () => {
      const mine = await createDropoffDonation(1);
      const other = await createDropoffDonation(1);

      await expectViolation(
        verify(mine.donationId, { dropoffId: mine.dropoffId }, [
          { clothing: other.itemIds[0] },
        ]),
        'donation_verification_items_target_check',
      );
    });

    it('rejects updates that would repoint a finalized verification', async () => {
      const verified = await createVerifiedFood();
      const other = await createDonation('FOOD');
      const otherDetail = await insertFood(db, other);
      const otherRequest = await insertRequest(other);

      await expectViolation(
        db`update donation_verifications
           set donation_id = ${other}, donation_request_id = ${otherRequest}
           where id = ${verified.verificationId}`,
        'donation_verifications_immutable_check',
      );
      await expectViolation(
        db`update donation_verification_items
           set donation_food_detail_id = ${otherDetail}
           where verification_id = ${verified.verificationId}`,
        'donation_verification_items_immutable_check',
      );
    });

    it('rejects moving a detail out of or into a verified donation', async () => {
      const verified = await createVerifiedDropoff();
      const other = await createDropoffDonation(1);

      await expectViolation(
        db`update donation_clothing_items set donation_id = ${other.donationId}
           where id = ${verified.itemIds[0]}`,
        'donation_clothing_items_verified_check',
      );
      await expectViolation(
        db`update donation_clothing_items
           set donation_id = ${verified.donationId}, sort_order = 99
           where id = ${other.itemIds[0]}`,
        'donation_clothing_items_verified_check',
      );
    });
  });

  describe('finalization', () => {
    it('cannot commit a verification that was not finalized', async () => {
      const { donationId, dropoffId, itemIds } = await createDropoffDonation(1);

      await expectViolation(
        insertVerification(db, donationId, { dropoffId }),
        'donation_verifications_must_be_finalized_check',
      );
      await inTransaction(async (tx) => {
        const id = await insertVerification(tx, donationId, { dropoffId });
        await insertLine(tx, id, { clothing: itemIds[0] });
        await expectViolation(
          tx`commit`,
          'donation_verifications_must_be_finalized_check',
        );
      });
    });

    it('cannot escape the commit check by changing the id', async () => {
      const { donationId, dropoffId } = await createDropoffDonation(1);

      await inTransaction(async (tx) => {
        const id = await insertVerification(tx, donationId, { dropoffId });
        await tx`update donation_verifications set id = ${randomUUID()} where id = ${id}`;
        await expectViolation(
          tx`commit`,
          'donation_verifications_must_be_finalized_check',
        );
      });
    });

    it('cannot insert a verification that is already finalized', async () => {
      const { donationId, dropoffId } = await createDropoffDonation(1);

      await expectViolation(
        db`insert into donation_verifications (
             donation_id, donation_dropoff_id, verified_by_user_id, outcome,
             verified_at, finalized_at
           ) values (${donationId}, ${dropoffId}, ${IDS.user}, 'REJECTED', now(), now())`,
        'donation_verifications_insert_open_check',
      );
    });

    it('rejects a verification with no lines', async () => {
      const { donationId, dropoffId } = await createDropoffDonation(1);

      await expectViolation(
        verify(donationId, { dropoffId }, []),
        'donation_verifications_items_required_check',
      );
    });

    it('requires a line for every donated item', async () => {
      const { donationId, dropoffId, itemIds } = await createDropoffDonation(2);

      await expectViolation(
        verify(donationId, { dropoffId }, [{ clothing: itemIds[0] }]),
        'donation_verifications_all_sources_listed_check',
      );
    });

    it('lets lines be corrected and removed while open', async () => {
      const { donationId, dropoffId, itemIds } = await createDropoffDonation(1);

      await inTransaction(async (tx) => {
        const id = await insertVerification(tx, donationId, { dropoffId });
        await insertLine(tx, id, { clothing: itemIds[0], accepted: '4' });
        await tx`delete from donation_verification_items where verification_id = ${id}`;
        await insertLine(tx, id, { clothing: itemIds[0], accepted: '4' });
        await tx`
          update donation_verification_items set accepted_quantity = 10
          where verification_id = ${id}`;
        await finalize(tx, id);
        await commitVerified(tx, donationId);
      });
    });

    it('rejects a line appended after finalization, even before commit', async () => {
      const committed = await createVerifiedDropoff();
      await expectViolation(
        insertLine(db, committed.verificationId, {
          clothing: committed.itemIds[0],
        }),
        'donation_verification_items_immutable_check',
      );

      const open = await createDropoffDonation(1);
      await inTransaction(async (tx) => {
        const id = await insertVerification(tx, open.donationId, {
          dropoffId: open.dropoffId,
        });
        await insertLine(tx, id, { clothing: open.itemIds[0] });
        await finalize(tx, id);
        await expectViolation(
          insertLine(tx, id, { clothing: open.itemIds[0] }),
          'donation_verification_items_immutable_check',
        );
      });
    });

    it('rejects any update or delete of a finalized verification', async () => {
      const { verificationId } = await createVerifiedFood();

      for (const change of [
        db`update donation_verifications set outcome = 'REJECTED' where id = ${verificationId}`,
        db`update donation_verifications set finalized_at = null where id = ${verificationId}`,
        db`delete from donation_verifications where id = ${verificationId}`,
      ]) {
        await expectViolation(change, 'donation_verifications_immutable_check');
      }
      for (const change of [
        db`update donation_verification_items set condition = 'x' where verification_id = ${verificationId}`,
        db`delete from donation_verification_items where verification_id = ${verificationId}`,
      ]) {
        await expectViolation(
          change,
          'donation_verification_items_immutable_check',
        );
      }
    });
  });

  describe('line quantities and units', () => {
    const verifyOneLine = async (line: Omit<Line, 'clothing'>) => {
      const { donationId, dropoffId, itemIds } = await createDropoffDonation(1);
      return verify(donationId, { dropoffId }, [
        { ...line, clothing: itemIds[0] },
      ]);
    };

    it('rejects a declared quantity different from the source', async () => {
      await expectViolation(
        verifyOneLine({ declared: '9' }),
        'donation_verification_items_declared_match_check',
      );
    });

    it('rejects a unit different from the source', async () => {
      await expectViolation(
        verifyOneLine({ unit: 'KG' }),
        'donation_verification_items_unit_match_check',
      );
    });

    it.each(['quantity', 'unit', 'donation'])(
      'rechecks the source %s at finalization',
      async (field) => {
        const mine = await createDropoffDonation(1);
        const otherDonation = await createDonation('CLOTHING', IDS.center);

        await inTransaction(async (tx) => {
          const id = await insertVerification(tx, mine.donationId, {
            dropoffId: mine.dropoffId,
          });
          await insertLine(tx, id, { clothing: mine.itemIds[0] });
          await tx`
            update donation_clothing_items set
              quantity = ${field === 'quantity' ? '9' : '10'},
              unit = ${field === 'unit' ? 'PAIR' : 'PIECE'},
              donation_id = ${field === 'donation' ? otherDonation : mine.donationId}
            where id = ${mine.itemIds[0]}`;
          await expectViolation(
            finalize(tx, id),
            'donation_verifications_source_match_check',
          );
        });
      },
    );

    it.each(['PIECE', 'PAIR', 'SET'])(
      'rejects a fractional accepted quantity of %s',
      async (unit) => {
        const donationId = await createDonation('CLOTHING', IDS.center);
        const itemId = await insertClothing(db, donationId, { unit });
        const dropoffId = await insertDropoff(donationId);
        await setDropoffStatus(db, dropoffId, 'PENDING_VERIFICATION');

        await expectViolation(
          verify(
            donationId,
            { dropoffId },
            [{ clothing: itemId, unit, accepted: '2.5' }],
            'PARTIALLY_ACCEPTED',
          ),
          'donation_verification_items_count_unit_whole_check',
        );
      },
    );

    it('allows a fractional accepted quantity of KG', async () => {
      const donationId = await createDonation('FOOD');
      const detailId = await insertFood(db, donationId);
      const requestId = await coordinate(donationId);

      await verify(
        donationId,
        { requestId },
        [{ food: detailId, unit: 'KG', accepted: '2.5' }],
        'PARTIALLY_ACCEPTED',
      );
    });

    it('keeps the accepted range and the rejection reason rules', async () => {
      await expectViolation(
        verifyOneLine({ accepted: '11' }),
        'donation_verification_items_accepted_quantity_check',
      );
      await expectViolation(
        verifyOneLine({ accepted: '-1' }),
        'donation_verification_items_accepted_quantity_check',
      );
      await expectViolation(
        verifyOneLine({ accepted: '4', reason: null }),
        'donation_verification_items_rejection_reason_check',
      );
    });
  });

  describe('outcome', () => {
    it.each<[Outcome, string, string, 'allowed' | 'rejected']>([
      ['FULLY_ACCEPTED', '10', '10', 'allowed'],
      ['FULLY_ACCEPTED', '10', '9', 'rejected'],
      ['FULLY_ACCEPTED', '0', '0', 'rejected'],
      ['PARTIALLY_ACCEPTED', '10', '0', 'allowed'],
      ['PARTIALLY_ACCEPTED', '4', '10', 'allowed'],
      ['PARTIALLY_ACCEPTED', '10', '10', 'rejected'],
      ['PARTIALLY_ACCEPTED', '0', '0', 'rejected'],
      ['REJECTED', '0', '0', 'allowed'],
      ['REJECTED', '0', '1', 'rejected'],
      ['REJECTED', '10', '10', 'rejected'],
    ])(
      '%s accepting %s and %s of 10 each is %s',
      async (outcome, first, second, expected) => {
        const { donationId, dropoffId, itemIds } =
          await createDropoffDonation(2);
        const attempt = verify(
          donationId,
          { dropoffId },
          [
            { clothing: itemIds[0], accepted: first },
            { clothing: itemIds[1], accepted: second },
          ],
          outcome,
        );

        if (expected === 'allowed') {
          await attempt;
          return;
        }
        await expectViolation(attempt, 'donation_verifications_outcome_check');
      },
    );
  });

  describe('source rows after finalization', () => {
    it('rejects any update or delete of a food detail', async () => {
      const { detailId } = await createVerifiedFood();

      for (const change of [
        db`update donation_food_details set food_name = 'x' where id = ${detailId}`,
        db`update donation_food_details set updated_at = now() where id = ${detailId}`,
        db`update donation_food_details set quantity = 9 where id = ${detailId}`,
        db`update donation_food_details set unit = 'LITRE' where id = ${detailId}`,
        db`delete from donation_food_details where id = ${detailId}`,
      ]) {
        await expectViolation(change, 'donation_food_details_verified_check');
      }
    });

    it('rejects descriptive clothing changes, new items and removals', async () => {
      const { donationId, itemIds } = await createVerifiedDropoff();

      for (const change of [
        db`update donation_clothing_items set item_type = 'x' where id = ${itemIds[0]}`,
        db`update donation_clothing_items set size = 'XL' where id = ${itemIds[0]}`,
        db`delete from donation_clothing_items where id = ${itemIds[1]}`,
      ]) {
        await expectViolation(change, 'donation_clothing_items_verified_check');
      }
      await expectViolation(
        insertClothing(db, donationId),
        'donation_clothing_items_verified_check',
      );
    });

    it('rejects puja updates, inserts and deletes', async () => {
      const donationId = await createDonation('PUJA');
      const detailId = await insertPuja(db, donationId);
      const requestId = await coordinate(donationId);
      await verify(donationId, { requestId }, [{ puja: detailId, unit: 'KG' }]);

      await expectViolation(
        db`update donation_puja_details set special_handling = 'x' where id = ${detailId}`,
        'donation_puja_details_verified_check',
      );
      await expectViolation(
        db`delete from donation_puja_details where id = ${detailId}`,
        'donation_puja_details_verified_check',
      );
      await expectViolation(
        insertPuja(db, donationId),
        'donation_puja_details_verified_check',
      );
    });

    it('leaves unverified details fully editable', async () => {
      const donationId = await createDonation('FOOD');
      const detailId = await insertFood(db, donationId);

      await db`
        update donation_food_details
        set food_name = 'x', quantity = 4, unit = 'LITRE'
        where id = ${detailId}`;
      await db`delete from donation_food_details where id = ${detailId}`;
      await insertFood(db, donationId);
    });
  });

  describe('donation after finalization', () => {
    it('locks every column that describes what was verified', async () => {
      const { donationId } = await createVerifiedFood();

      await expectViolation(
        db`update donations set category = 'PUJA' where id = ${donationId}`,
        'donations_category_change_check',
      );
      for (const change of [
        db`update donations set handover_method = 'COLLECTION_CENTER_DROPOFF' where id = ${donationId}`,
        db`update donations set receiver_organization_id = ${IDS.otherNgo} where id = ${donationId}`,
        db`update donations set receiver_organization_id = null where id = ${donationId}`,
        db`update donations set donor_organization_id = ${IDS.eventActorOrg} where id = ${donationId}`,
        db`update donations set donation_code = 'other' where id = ${donationId}`,
        db`update donations set donor_address_snapshot = '{"city":"x"}' where id = ${donationId}`,
        db`update donations set description = 'x' where id = ${donationId}`,
        db`update donations set donor_location = 'SRID=4326;POINT(77.00000000001 28)' where id = ${donationId}`,
      ]) {
        await expectViolation(change, 'donations_verified_lock_check');
      }
    });

    it('allows operational columns but not an unrelated status', async () => {
      const { donationId } = await createVerifiedFood();
      const dropoff = await createVerifiedDropoff();

      await db`
        update donations
        set availability_state = 'EXPIRED', updated_at = now()
        where id = ${donationId}`;
      await db`
        update donation_dropoffs set status = 'VERIFIED', arrived_at = now()
        where id = ${dropoff.dropoffId}`;

      await expectViolation(
        setStatus(db, donationId, 'IN_PROGRESS'),
        'donations_verified_status_check',
      );
    });

    it('locks the receiver and location on the request and drop-off', async () => {
      const food = await createVerifiedFood();
      const dropoff = await createVerifiedDropoff();

      await expectViolation(
        db`update donation_requests
           set receiver_organization_id = ${IDS.otherNgo}, receiver_location_id = ${IDS.otherNgoLocation}
           where id = ${food.requestId}`,
        'donation_requests_verified_receiver_check',
      );
      await expectViolation(
        db`update donation_dropoffs set collection_center_location_id = ${IDS.centerSecondLocation}
           where id = ${dropoff.dropoffId}`,
        'donation_dropoffs_verified_receiver_check',
      );
      await inTransaction(async (tx) => {
        await tx`set constraints donation_dropoffs_donation_receiver_fk deferred`;
        await expectViolation(
          moveDonation(tx, dropoff.donationId),
          'donations_verified_lock_check',
        );
      });
    });
  });

  describe('drop-off center before verification', () => {
    it('must be the donation receiver', async () => {
      const donationId = await createDonation('CLOTHING', IDS.center);

      await expectViolation(
        insertDropoff(donationId, IDS.otherCenter, IDS.otherCenterLocation),
        'donation_dropoffs_donation_receiver_fk',
      );
      await insertDropoff(donationId);
      await expectViolation(
        moveDonation(db, donationId),
        'donation_dropoffs_donation_receiver_fk',
      );
    });

    it('can be switched in one transaction with the check deferred', async () => {
      const { donationId } = await createDropoffDonation(1);

      await inTransaction(async (tx) => {
        await tx`set constraints donation_dropoffs_donation_receiver_fk deferred`;
        await moveDonation(tx, donationId);
        await tx`
          update donation_dropoffs
          set collection_center_organization_id = ${IDS.otherCenter},
              collection_center_location_id = ${IDS.otherCenterLocation}
          where donation_id = ${donationId}`;
        await tx`commit`;
      });

      const [row] = await db`
        select d.receiver_organization_id as receiver,
               o.collection_center_organization_id as center
        from donations d join donation_dropoffs o on o.donation_id = d.id
        where d.id = ${donationId}`;
      expect(row).toEqual({
        receiver: IDS.otherCenter,
        center: IDS.otherCenter,
      });
    });

    it('rejects a mismatch at commit when deferred', async () => {
      const { donationId } = await createDropoffDonation(1);

      await inTransaction(async (tx) => {
        await tx`set constraints donation_dropoffs_donation_receiver_fk deferred`;
        await moveDonation(tx, donationId);
        await expectViolation(
          tx`commit`,
          'donation_dropoffs_donation_receiver_fk',
        );
      });
    });
  });

  describe('receiver at finalization', () => {
    const verifyFood = (food: {
      donationId: string;
      requestId: string;
      target: Line;
    }) =>
      verify(food.donationId, { requestId: food.requestId }, [
        { ...food.target, unit: 'KG' },
      ]);

    it.each([
      'PENDING',
      'COORDINATION_PENDING',
      'CLOSED',
      'REJECTED',
      'EXPIRED',
    ])('rejects a %s request', async (status) => {
      const food = await createCoordinated('FOOD');
      await db`
        update donation_requests
        set status = ${status}, coordination_deadline_at = now()
        where id = ${food.requestId}`;

      await expectViolation(
        verifyFood(food),
        'donation_verifications_request_coordinated_check',
      );
    });

    it.each([
      ['no', null],
      ['another', IDS.otherNgo],
    ])('rejects %s donation receiver on an NGO pickup', async (_, receiver) => {
      const food = await createCoordinated('FOOD');
      await db`
        update donations set receiver_organization_id = ${receiver}
        where id = ${food.donationId}`;

      await expectViolation(
        verifyFood(food),
        'donation_verifications_receiver_match_check',
      );
    });

    it('rejects a donation receiver other than the drop-off center', async () => {
      const { donationId, dropoffId, itemIds } = await createDropoffDonation(1);

      await inTransaction(async (tx) => {
        await tx`set constraints donation_dropoffs_donation_receiver_fk deferred`;
        await moveDonation(tx, donationId);
        const id = await insertVerification(tx, donationId, { dropoffId });
        await insertLine(tx, id, { clothing: itemIds[0] });
        await expectViolation(
          finalize(tx, id),
          'donation_verifications_receiver_match_check',
        );
      });
    });

    it('accepts an NGO receiver on a home pickup', async () => {
      const food = await createCoordinated('FOOD');

      await verify(food.donationId, { requestId: food.requestId }, [
        { ...food.target, unit: 'KG' },
      ]);
    });

    it('accepts a community kitchen receiver on a home pickup', async () => {
      const kitchenId = randomUUID();
      const kitchenLocationId = randomUUID();
      await db`
        insert into organizations (id, name, type, capability, status, created_by_user_id)
        values (${kitchenId}, 'Kitchen', 'COMMUNITY_KITCHEN', 'RECEIVE', 'ACTIVE', ${IDS.user})`;
      await db`
        insert into organization_locations (
          id, organization_id, name, address_line1, city, state, postal_code,
          country, location
        ) values (
          ${kitchenLocationId}, ${kitchenId}, 'n', 'a', 'c', 's', 'p', 'IN',
          'SRID=4326;POINT(77 28)'
        )`;
      const donationId = await createDonation('FOOD');
      const detailId = await insertFood(db, donationId);
      const [request] = await db<{ id: string }[]>`
        insert into donation_requests (
          donation_id, receiver_organization_id, receiver_location_id,
          requested_by_user_id
        ) values (${donationId}, ${kitchenId}, ${kitchenLocationId}, ${IDS.user})
        returning id`;
      await db`
        update donation_requests
        set status = 'COORDINATED', coordination_confirmed_at = now()
        where id = ${request.id}`;
      await db`
        update donations set receiver_organization_id = ${kitchenId}
        where id = ${donationId}`;

      await verify(donationId, { requestId: request.id }, [
        { food: detailId, unit: 'KG' },
      ]);
    });

    it('accepts a shelter receiver on a home pickup', async () => {
      const shelterId = randomUUID();
      const shelterLocationId = randomUUID();
      await db`
        insert into organizations (id, name, type, capability, status, created_by_user_id)
        values (${shelterId}, 'Shelter', 'SHELTER', 'RECEIVE', 'ACTIVE', ${IDS.user})`;
      await db`
        insert into organization_locations (
          id, organization_id, name, address_line1, city, state, postal_code,
          country, location
        ) values (
          ${shelterLocationId}, ${shelterId}, 'n', 'a', 'c', 's', 'p', 'IN',
          'SRID=4326;POINT(77 28)'
        )`;
      const donationId = await createDonation('FOOD');
      const detailId = await insertFood(db, donationId);
      const [request] = await db<{ id: string }[]>`
        insert into donation_requests (
          donation_id, receiver_organization_id, receiver_location_id,
          requested_by_user_id
        ) values (${donationId}, ${shelterId}, ${shelterLocationId}, ${IDS.user})
        returning id`;
      await db`
        update donation_requests
        set status = 'COORDINATED', coordination_confirmed_at = now()
        where id = ${request.id}`;
      await db`
        update donations set receiver_organization_id = ${shelterId}
        where id = ${donationId}`;

      await verify(donationId, { requestId: request.id }, [
        { food: detailId, unit: 'KG' },
      ]);
    });

    it('accepts a collection center receiver on a drop-off', async () => {
      const { donationId, dropoffId, itemIds } = await createDropoffDonation(1);

      await verify(donationId, { dropoffId }, [{ clothing: itemIds[0] }]);
    });

    it('rejects a collection center receiver on a home pickup', async () => {
      const food = await createCoordinated('FOOD');
      await db`update organizations set type = 'COLLECTION_CENTER' where id = ${IDS.ngo}`;
      try {
        await expectViolation(
          verify(food.donationId, { requestId: food.requestId }, [
            { ...food.target, unit: 'KG' },
          ]),
          'donation_verifications_receiver_type_check',
        );
      } finally {
        await db`update organizations set type = 'NGO' where id = ${IDS.ngo}`;
      }
    });

    it('rejects an NGO receiver on a center drop-off', async () => {
      const { donationId, dropoffId, itemIds } = await createDropoffDonation(1);
      await db`update organizations set type = 'NGO' where id = ${IDS.center}`;
      try {
        await expectViolation(
          verify(donationId, { dropoffId }, [{ clothing: itemIds[0] }]),
          'donation_verifications_receiver_type_check',
        );
      } finally {
        await db`update organizations set type = 'COLLECTION_CENTER' where id = ${IDS.center}`;
      }
    });

    it('waits for a request status change, then rejects it', async () => {
      const food = await createCoordinated('FOOD');

      await inTransaction(async (editor) => {
        await editor`update donation_requests set status = 'EXPIRED' where id = ${food.requestId}`;

        await inTransaction(async (verifier) => {
          const id = await insertVerification(verifier, food.donationId, {
            requestId: food.requestId,
          });
          await insertLine(verifier, id, { ...food.target, unit: 'KG' });
          const finalizing = await startBlocked(verifier, () =>
            finalize(verifier, id),
          );
          await editor`commit`;
          expect(await finalizing.outcome).toMatchObject({
            constraint_name: 'donation_verifications_request_coordinated_check',
          });
        });
      });
    });
  });

  describe('donation status', () => {
    const openAndFinalize = async (
      tx: Sql,
      donation: { donationId: string; dropoffId: string; itemIds: string[] },
      statusBefore?: string,
    ) => {
      const id = await insertVerification(tx, donation.donationId, {
        dropoffId: donation.dropoffId,
      });
      await insertLine(tx, id, { clothing: donation.itemIds[0] });
      if (statusBefore) await setStatus(tx, donation.donationId, statusBefore);
      await finalize(tx, id);
    };

    it.each<[Outcome, string]>([
      ['FULLY_ACCEPTED', '10'],
      ['PARTIALLY_ACCEPTED', '4'],
      ['REJECTED', '0'],
    ])(
      'allows only the matching status after %s',
      async (outcome, accepted) => {
        const { donationId, dropoffId, itemIds } =
          await createDropoffDonation(1);
        await verify(
          donationId,
          { dropoffId },
          [{ clothing: itemIds[0], accepted }],
          outcome,
        );

        const [row] =
          await db`select status from donations where id = ${donationId}`;
        expect(row.status).toBe(STATUS_FOR[outcome]);
        for (const status of DONATION_STATUSES) {
          if (status === STATUS_FOR[outcome]) continue;
          await expectViolation(
            setStatus(db, donationId, status),
            'donations_verified_status_check',
          );
        }
      },
    );

    it('cannot commit a finalized verification with the status unchanged', async () => {
      const donation = await createDropoffDonation(1);

      await inTransaction(async (tx) => {
        await openAndFinalize(tx, donation);
        await expectViolation(
          tx`commit`,
          'donation_verifications_status_match_check',
        );
      });
    });

    it.each(['IN_PROGRESS', 'CANCELLED', 'EXPIRED'])(
      'cannot commit %s set before a full acceptance',
      async (status) => {
        const donation = await createDropoffDonation(1);

        await inTransaction(async (tx) => {
          await openAndFinalize(tx, donation, status);
          await expectViolation(
            tx`commit`,
            'donation_verifications_status_match_check',
          );
        });
      },
    );

    it.each(['COMPLETED', 'PARTIALLY_ACCEPTED', 'REJECTED'])(
      'rejects %s set before finalization',
      async (status) => {
        const donation = await createDropoffDonation(1);

        await inTransaction(async (tx) => {
          await expectViolation(
            openAndFinalize(tx, donation, status),
            'donations_status_requires_verification_check',
          );
        });
      },
    );
  });

  describe('certificates', () => {
    it('needs a finalized verification', async () => {
      const { donationId, dropoffId, itemIds } = await createDropoffDonation(1);

      await expectViolation(
        insertCertificate(db, donationId),
        'donation_certificates_verification_required_check',
      );
      await inTransaction(async (tx) => {
        const id = await insertVerification(tx, donationId, { dropoffId });
        await insertLine(tx, id, { clothing: itemIds[0] });
        await expectViolation(
          insertCertificate(tx, donationId),
          'donation_certificates_verification_required_check',
        );
      });
    });

    it('is refused for a rejected donation', async () => {
      const { donationId, dropoffId, itemIds } = await createDropoffDonation(1);
      await verify(
        donationId,
        { dropoffId },
        [{ clothing: itemIds[0], accepted: '0' }],
        'REJECTED',
      );

      await expectViolation(
        insertCertificate(db, donationId),
        'donation_certificates_accepted_quantity_check',
      );
    });

    it('is issued once for a partially accepted donation', async () => {
      const { donationId, dropoffId, itemIds } = await createDropoffDonation(2);
      await verify(
        donationId,
        { dropoffId },
        [
          { clothing: itemIds[0], accepted: '0' },
          { clothing: itemIds[1], accepted: '1' },
        ],
        'PARTIALLY_ACCEPTED',
      );

      await insertCertificate(db, donationId);
      await expectViolation(
        insertCertificate(db, donationId),
        'donation_certificates_donation_id_unique',
      );
    });

    it('can be issued in the verification transaction', async () => {
      const { donationId, dropoffId, itemIds } = await createDropoffDonation(1);

      await inTransaction(async (tx) => {
        const id = await insertVerification(tx, donationId, { dropoffId });
        await insertLine(tx, id, { clothing: itemIds[0] });
        await finalize(tx, id);
        await insertCertificate(tx, donationId);
        await commitVerified(tx, donationId);
      });
    });

    it('cannot be updated, deleted or truncated', async () => {
      const { donationId } = await createVerifiedDropoff();
      await insertCertificate(db, donationId);

      for (const change of [
        db`update donation_certificates set certificate_number = 'RG-CERT-2026-999999' where donation_id = ${donationId}`,
        db`update donation_certificates set issued_at = now() where donation_id = ${donationId}`,
        db`delete from donation_certificates where donation_id = ${donationId}`,
        db`insert into donation_certificates (donation_id, certificate_number, issued_at)
           values (${donationId}, 'RG-CERT-2026-999998', now())
           on conflict (donation_id) do update set issued_at = now()`,
        db`truncate donation_certificates`,
        db`truncate donations cascade`,
      ]) {
        await expectViolation(change, 'donation_certificates_immutable_check');
      }
    });
  });

  describe('receiver address snapshot', () => {
    const fillLocation = (locationId: string) => db`
      update organization_locations set
        address_line1 = '1 Main Road', address_line2 = 'Block B',
        landmark = 'Near park', contact_name = 'Asha',
        contact_phone = '+911234567890', city = 'Pune', state = 'MH',
        postal_code = '411001', country = 'IN',
        location = 'SRID=4326;POINT(73.8567 18.5204)'
      where id = ${locationId}`;
    const expected = {
      addressLine1: '1 Main Road',
      addressLine2: 'Block B',
      landmark: 'Near park',
      contactName: 'Asha',
      contactPhone: '+911234567890',
      city: 'Pune',
      state: 'MH',
      postalCode: '411001',
      country: 'IN',
      latitude: 18.5204,
      longitude: 73.8567,
    };

    it('copies the NGO location of an NGO pickup', async () => {
      await fillLocation(IDS.ngoLocation);
      const { verificationId } = await createVerifiedFood();

      expect(await snapshotOf(verificationId)).toEqual(expected);
    });

    it('copies the center location of a drop-off', async () => {
      await fillLocation(IDS.centerLocation);
      const { verificationId } = await createVerifiedDropoff();

      expect(await snapshotOf(verificationId)).toEqual(expected);
    });

    it('replaces a snapshot written by the caller', async () => {
      await fillLocation(IDS.centerLocation);
      const { donationId, dropoffId, itemIds } = await createDropoffDonation(1);
      let verificationId = '';

      await inTransaction(async (tx) => {
        verificationId = await insertVerification(tx, donationId, {
          dropoffId,
        });
        await tx`
          update donation_verifications
          set receiver_address_snapshot = '{"city":"forged"}'
          where id = ${verificationId}`;
        await insertLine(tx, verificationId, { clothing: itemIds[0] });
        await finalize(tx, verificationId);
        await commitVerified(tx, donationId);
      });

      expect(await snapshotOf(verificationId)).toEqual(expected);
    });

    it('stays fixed while the location remains editable', async () => {
      await fillLocation(IDS.ngoLocation);
      const { verificationId } = await createVerifiedFood();

      await setCity(IDS.ngoLocation, 'Mumbai');

      expect(await snapshotOf(verificationId)).toEqual(expected);
      await expectViolation(
        db`update donation_verifications set receiver_address_snapshot = '{}' where id = ${verificationId}`,
        'donation_verifications_immutable_check',
      );
    });

    it('waits for a location edit in progress and copies the result', async () => {
      await setCity(IDS.ngoLocation, 'Before');
      const food = await createCoordinated('FOOD');
      let verificationId = '';

      await inTransaction(async (editor) => {
        await lockAndSetCity(editor, 'After');

        await inTransaction(async (verifier) => {
          verificationId = await insertVerification(verifier, food.donationId, {
            requestId: food.requestId,
          });
          await insertLine(verifier, verificationId, {
            ...food.target,
            unit: 'KG',
          });
          const finalizing = await startBlocked(verifier, () =>
            finalize(verifier, verificationId),
          );
          await editor`commit`;
          expect(await finalizing.outcome).toBeNull();
          await commitVerified(verifier, food.donationId);
        });
      });

      expect(await snapshotOf(verificationId)).toMatchObject({ city: 'After' });
    });

    it('makes a later location edit wait until the copy commits', async () => {
      await setCity(IDS.ngoLocation, 'Before');
      const food = await createCoordinated('FOOD');
      let verificationId = '';

      await inTransaction(async (verifier) => {
        verificationId = await insertVerification(verifier, food.donationId, {
          requestId: food.requestId,
        });
        await insertLine(verifier, verificationId, {
          ...food.target,
          unit: 'KG',
        });
        await finalize(verifier, verificationId);

        await inTransaction(async (editor) => {
          const edit = await startBlocked(editor, () =>
            lockAndSetCity(editor, 'After'),
          );
          await commitVerified(verifier, food.donationId);
          expect(await edit.outcome).toBeNull();
          await editor`commit`;
        });
      });

      expect(await snapshotOf(verificationId)).toMatchObject({
        city: 'Before',
      });
    });
  });

  describe('units and precision', () => {
    const inserts = {
      FOOD: insertFood,
      CLOTHING: insertClothing,
      PUJA: insertPuja,
    };

    it.each<Category>(['FOOD', 'CLOTHING', 'PUJA'])(
      'rejects a non-canonical %s unit',
      async (category) => {
        const donationId = await createDonation(category);

        for (const unit of ['kg', 'Kg', ' KG', 'KG ', '\tKG', '']) {
          await expectViolation(
            inserts[category](db, donationId, { unit }),
            `${DETAIL_TABLES[category]}_unit_catalog_check`,
          );
        }
      },
    );

    it('rejects a non-canonical catalog unit', async () => {
      await expectViolation(
        db`insert into donation_catalog_options (category, field_key, value, label, quantity_precision)
           values ('FOOD', 'unit', 'kg ', 'Kilogram', 3)`,
        'donation_catalog_options_unit_value_check',
      );
    });

    it.each<Category>(['FOOD', 'CLOTHING', 'PUJA'])(
      'keeps %s count units whole, donated and accepted',
      async (category) => {
        const donationId = await createDonation(category);
        await expectViolation(
          inserts[category](db, donationId, { unit: 'SET', quantity: '2.5' }),
          `${DETAIL_TABLES[category]}_count_unit_whole_check`,
        );

        const item = await createCoordinated(category, { unit: 'PIECE' });
        await expectViolation(
          verify(
            item.donationId,
            { requestId: item.requestId },
            [{ ...item.target, accepted: '2.5' }],
            'PARTIALLY_ACCEPTED',
          ),
          'donation_verification_items_count_unit_whole_check',
        );
      },
    );

    it.each<[Category, string, string, string]>([
      ['FOOD', 'LITRE', '2.55', '2.5'],
      ['CLOTHING', 'METRE', '1.25', '1.2'],
      ['PUJA', 'GRAM', '10.5', '10'],
    ])(
      'enforces the catalog precision of donated %s',
      async (category, unit, tooFine, allowed) => {
        const donationId = await createDonation(category);
        const constraint = `${DETAIL_TABLES[category]}_quantity_precision_check`;

        await expectViolation(
          inserts[category](db, donationId, { unit, quantity: tooFine }),
          constraint,
        );
        const id = await inserts[category](db, donationId, {
          unit,
          quantity: allowed,
        });
        await expectViolation(
          db`update ${db(DETAIL_TABLES[category])} set quantity = ${tooFine} where id = ${id}`,
          constraint,
        );
      },
    );

    it('applies precision per category and only where configured', async () => {
      const puja = await createDonation('PUJA');
      await insertPuja(db, puja, { unit: 'LITRE', quantity: '2.555' });
      const food = await createDonation('FOOD');
      await insertFood(db, food, { unit: 'KG', quantity: '2.125' });
    });

    it('enforces the catalog precision of accepted quantities', async () => {
      const food = await createCoordinated('FOOD', { unit: 'LITRE' });
      const attempt = (accepted: string) =>
        verify(
          food.donationId,
          { requestId: food.requestId },
          [{ ...food.target, unit: 'LITRE', accepted }],
          'PARTIALLY_ACCEPTED',
        );

      await expectViolation(
        attempt('2.55'),
        'donation_verification_items_quantity_precision_check',
      );
      await attempt('2.5');
    });
  });

  describe('verified request and drop-off lifecycle', () => {
    it.each([
      'PENDING',
      'COORDINATION_PENDING',
      'REJECTED',
      'EXPIRED',
      'CLOSED',
    ])('keeps a verified request from becoming %s', async (status) => {
      const { requestId } = await createVerifiedFood();

      await expectViolation(
        setRequestStatus(db, requestId, status),
        'donation_requests_verified_status_check',
      );
    });

    it('leaves other requests and columns editable', async () => {
      const food = await createCoordinated('FOOD');
      const [other] = await db<{ id: string }[]>`
        insert into donation_requests (
          donation_id, receiver_organization_id, receiver_location_id,
          requested_by_user_id
        ) values (${food.donationId}, ${IDS.otherNgo}, ${IDS.otherNgoLocation}, ${IDS.user})
        returning id`;
      await verify(food.donationId, { requestId: food.requestId }, [
        { ...food.target, unit: 'KG' },
      ]);

      await setRequestStatus(db, other.id, 'CLOSED');
      await db`
        update donation_requests set status = 'COORDINATED', message = 'x'
        where id = ${food.requestId}`;
    });

    it('lets a verified drop-off become VERIFIED and nothing else', async () => {
      const { dropoffId } = await createVerifiedDropoff();
      const rejects = async (statuses: string[]) => {
        for (const status of statuses) {
          await expectViolation(
            setDropoffStatus(db, dropoffId, status),
            'donation_dropoffs_verified_status_check',
          );
        }
      };

      await rejects(['CANCELLED', 'AWAITING_DROPOFF']);
      await setDropoffStatus(db, dropoffId, 'VERIFIED');
      await rejects(['CANCELLED', 'PENDING_VERIFICATION', 'AWAITING_DROPOFF']);
    });

    it('freezes the request as soon as it is finalized', async () => {
      const food = await createCoordinated('FOOD');

      await inTransaction(async (tx) => {
        const id = await insertVerification(tx, food.donationId, {
          requestId: food.requestId,
        });
        await insertLine(tx, id, { ...food.target, unit: 'KG' });
        await finalize(tx, id);
        await expectViolation(
          setRequestStatus(tx, food.requestId, 'CLOSED'),
          'donation_requests_verified_status_check',
        );
      });
    });

    it('rejects a new request after the donation is verified', async () => {
      const { donationId } = await createVerifiedFood();

      await expectViolation(
        insertRequest(donationId),
        'donation_requests_verified_insert_check',
      );
    });

    it('rejects moving a request onto a verified donation', async () => {
      const verified = await createVerifiedFood();
      const other = await createDonation('FOOD');
      const requestId = await insertRequest(other);

      await expectViolation(
        db`update donation_requests set donation_id = ${verified.donationId}
           where id = ${requestId}`,
        'donation_requests_verified_update_check',
      );
    });

    it('rejects a request status change that races finalization', async () => {
      const food = await createCoordinated('FOOD');

      await inTransaction(async (verifier) => {
        const id = await insertVerification(verifier, food.donationId, {
          requestId: food.requestId,
        });
        await insertLine(verifier, id, { ...food.target, unit: 'KG' });
        await finalize(verifier, id);

        await inTransaction(async (editor) => {
          const edit = await startBlocked(editor, () =>
            setRequestStatus(editor, food.requestId, 'EXPIRED'),
          );
          await commitVerified(verifier, food.donationId);
          expect(await edit.outcome).toMatchObject({
            constraint_name: 'donation_requests_verified_status_check',
          });
        });
      });
    });
  });

  describe('handover method and drop-off state', () => {
    it('rejects an NGO verification of a center drop-off donation', async () => {
      const donationId = await createDonation('FOOD', IDS.center);
      const detailId = await insertFood(db, donationId);
      const requestId = await coordinate(donationId);

      await expectViolation(
        verify(donationId, { requestId }, [{ food: detailId, unit: 'KG' }]),
        'donation_verifications_handover_method_check',
      );
    });

    it('rejects a center verification of a home pickup donation', async () => {
      const donationId = await createDonation('CLOTHING');
      await db`
        update donations set receiver_organization_id = ${IDS.center}
        where id = ${donationId}`;
      const itemId = await insertClothing(db, donationId);
      const dropoffId = await insertDropoff(donationId);
      await setDropoffStatus(db, dropoffId, 'PENDING_VERIFICATION');

      await expectViolation(
        verify(donationId, { dropoffId }, [{ clothing: itemId }]),
        'donation_verifications_handover_method_check',
      );
    });

    it('rejects a cancelled drop-off', async () => {
      const { donationId, dropoffId, itemIds } = await createDropoffDonation(1);
      await setDropoffStatus(db, dropoffId, 'CANCELLED');

      await expectViolation(
        verify(donationId, { dropoffId }, [{ clothing: itemIds[0] }]),
        'donation_verifications_dropoff_cancelled_check',
      );
    });

    it('rejects verification from AWAITING_DROPOFF', async () => {
      const donationId = await createDonation('CLOTHING', IDS.center);
      const itemId = await insertClothing(db, donationId);
      const dropoffId = await insertDropoff(donationId);

      await expectViolation(
        verify(donationId, { dropoffId }, [{ clothing: itemId }]),
        'donation_verifications_dropoff_pending_verification_check',
      );
    });

    it('accepts verification from PENDING_VERIFICATION', async () => {
      const { donationId, dropoffId, itemIds } = await createDropoffDonation(1);

      await verify(donationId, { dropoffId }, [{ clothing: itemIds[0] }]);
    });

    it('rejects VERIFIED before the verification is finalized', async () => {
      const { dropoffId } = await createDropoffDonation(1);

      await expectViolation(
        setDropoffStatus(db, dropoffId, 'VERIFIED'),
        'donation_dropoffs_verified_requires_verification_check',
      );
    });

    it('cannot commit a drop-off verification unless the drop-off is VERIFIED', async () => {
      const { donationId, dropoffId, itemIds } = await createDropoffDonation(1);

      await inTransaction(async (tx) => {
        await tx`select id from donations where id = ${donationId} for update`;
        const id = await insertVerification(tx, donationId, { dropoffId });
        await insertLine(tx, id, { clothing: itemIds[0] });
        await finalize(tx, id);
        await setStatus(tx, donationId, 'COMPLETED');
        await expectViolation(
          tx`commit`,
          'donation_verifications_dropoff_verified_check',
        );
      });
    });

    it('allows VERIFIED after finalization in the same transaction', async () => {
      const { donationId, dropoffId, itemIds } = await createDropoffDonation(1);

      await inTransaction(async (tx) => {
        await tx`select id from donations where id = ${donationId} for update`;
        const id = await insertVerification(tx, donationId, { dropoffId });
        await insertLine(tx, id, { clothing: itemIds[0] });
        await finalize(tx, id);
        await setStatus(tx, donationId, 'COMPLETED');
        await setDropoffStatus(tx, dropoffId, 'VERIFIED');
        await tx`commit`;
      });

      const [row] =
        await db`select status from donation_dropoffs where id = ${dropoffId}`;
      expect(row.status).toBe('VERIFIED');
    });

    it('waits for a cancellation in progress, then rejects it', async () => {
      const { donationId, dropoffId, itemIds } = await createDropoffDonation(1);

      await inTransaction(async (editor) => {
        await setDropoffStatus(editor, dropoffId, 'CANCELLED');

        await inTransaction(async (verifier) => {
          const id = await insertVerification(verifier, donationId, {
            dropoffId,
          });
          await insertLine(verifier, id, { clothing: itemIds[0] });
          const finalizing = await startBlocked(verifier, () =>
            finalize(verifier, id),
          );
          await editor`commit`;
          expect(await finalizing.outcome).toMatchObject({
            constraint_name: 'donation_verifications_dropoff_cancelled_check',
          });
        });
      });
    });
  });

  describe('final status without a verification', () => {
    it.each(['COMPLETED', 'PARTIALLY_ACCEPTED', 'REJECTED'])(
      'rejects %s on update and insert',
      async (status) => {
        const donationId = await createDonation('FOOD');

        await expectViolation(
          setStatus(db, donationId, status),
          'donations_status_requires_verification_check',
        );
        await expectViolation(
          createDonation('FOOD', null, status),
          'donations_status_requires_verification_check',
        );
      },
    );

    it('rejects it while the verification is still open', async () => {
      const { donationId, dropoffId } = await createDropoffDonation(1);

      await inTransaction(async (tx) => {
        await insertVerification(tx, donationId, { dropoffId });
        await expectViolation(
          setStatus(tx, donationId, 'COMPLETED'),
          'donations_status_requires_verification_check',
        );
      });
    });

    it('leaves the other statuses free', async () => {
      const donationId = await createDonation('FOOD');

      for (const status of [
        'IN_PROGRESS',
        'CANCELLED',
        'EXPIRED',
        'PUBLISHED',
      ]) {
        await setStatus(db, donationId, status);
      }
    });
  });

  describe('catalog units', () => {
    const inserts = {
      FOOD: insertFood,
      CLOTHING: insertClothing,
      PUJA: insertPuja,
    };

    it.each<[Category, string]>([
      ['FOOD', 'METRE'],
      ['CLOTHING', 'LITRE'],
      ['PUJA', 'METRE'],
    ])(
      'rejects unknown, inactive and other-category %s units',
      async (category, foreignUnit) => {
        const donationId = await createDonation(category);
        const constraint = `${DETAIL_TABLES[category]}_unit_catalog_check`;

        for (const unit of ['BOX', 'CRATE', foreignUnit]) {
          await expectViolation(
            inserts[category](db, donationId, { unit }),
            constraint,
          );
        }
        const id = await inserts[category](db, donationId, { unit: 'KG' });
        await expectViolation(
          db`update ${db(DETAIL_TABLES[category])} set unit = 'BOX' where id = ${id}`,
          constraint,
        );
      },
    );

    it('requires a precision on every unit option', async () => {
      await expectViolation(
        db`insert into donation_catalog_options (category, field_key, value, label)
           values ('FOOD', 'unit', 'DOZEN', 'Dozen')`,
        'donation_catalog_options_unit_precision_check',
      );
    });

    it('keeps donations usable when their unit is deactivated', async () => {
      const unitId = await insertUnit('FOOD', 'SACK', 1);
      const food = await createCoordinated('FOOD', { unit: 'SACK' });
      await db`update donation_catalog_options set is_active = false where id = ${unitId}`;

      await expectViolation(
        insertFood(db, await createDonation('FOOD'), { unit: 'SACK' }),
        'donation_food_details_unit_catalog_check',
      );
      await db`
        update donation_food_details set food_name = 'x', unit = 'SACK', quantity = 10
        where id = ${food.detailId}`;
      await expectViolation(
        db`update donation_food_details set quantity = 9 where id = ${food.detailId}`,
        'donation_food_details_unit_catalog_check',
      );
      await verify(food.donationId, { requestId: food.requestId }, [
        { ...food.target, unit: 'SACK' },
      ]);
    });

    it.each<Category>(['FOOD', 'CLOTHING', 'PUJA'])(
      'freezes a referenced %s unit and still accepts the full quantity',
      async (category) => {
        const unit = `BALE_${category}`;
        const unitId = await insertUnit(category, unit, 2);
        const item = await createCoordinated(category, {
          unit,
          quantity: '2.25',
        });
        const otherCategory = category === 'FOOD' ? 'PUJA' : 'FOOD';

        for (const change of [
          db`update donation_catalog_options set quantity_precision = 0 where id = ${unitId}`,
          db`update donation_catalog_options set quantity_precision = 3 where id = ${unitId}`,
          db`update donation_catalog_options set value = 'BALE_X' where id = ${unitId}`,
          db`update donation_catalog_options set field_key = 'size' where id = ${unitId}`,
          db`update donation_catalog_options set category = ${otherCategory} where id = ${unitId}`,
          db`delete from donation_catalog_options where id = ${unitId}`,
        ]) {
          await expectViolation(
            change,
            'donation_catalog_options_referenced_unit_check',
          );
        }
        await db`
          update donation_catalog_options
          set label = 'Bale', sort_order = 5, is_active = false, quantity_precision = 2
          where id = ${unitId}`;
        await verify(item.donationId, { requestId: item.requestId }, [
          { ...item.target, unit, declared: '2.25' },
        ]);
      },
    );

    it('lets an unreferenced unit change and be removed', async () => {
      const unitId = await insertUnit('FOOD', 'PALLET', 2);

      await db`update donation_catalog_options set quantity_precision = 0 where id = ${unitId}`;
      await db`delete from donation_catalog_options where id = ${unitId}`;
    });

    it('makes a precision change wait for a donation using the unit', async () => {
      const unitId = await insertUnit('FOOD', 'BUNCH', 2);
      const donationId = await createDonation('FOOD');

      await inTransaction(async (writer) => {
        await insertFood(writer, donationId, {
          unit: 'BUNCH',
          quantity: '2.25',
        });

        await inTransaction(async (editor) => {
          const edit = await startBlocked(
            editor,
            () =>
              editor`update donation_catalog_options set quantity_precision = 0 where id = ${unitId}`,
          );
          await writer`commit`;
          expect(await edit.outcome).toMatchObject({
            constraint_name: 'donation_catalog_options_referenced_unit_check',
          });
        });
      });
    });

    it('makes a donation wait for a precision change and follow it', async () => {
      const unitId = await insertUnit('FOOD', 'PACK', 2);
      const donationId = await createDonation('FOOD');

      await inTransaction(async (editor) => {
        await editor`update donation_catalog_options set quantity_precision = 0 where id = ${unitId}`;

        await inTransaction(async (writer) => {
          const insert = await startBlocked(writer, () =>
            insertFood(writer, donationId, { unit: 'PACK', quantity: '2.25' }),
          );
          await editor`commit`;
          expect(await insert.outcome).toMatchObject({
            constraint_name: 'donation_food_details_quantity_precision_check',
          });
        });
      });
    });
  });

  describe('concurrent writers', () => {
    it('rejects a quantity change that races a finalizing verification', async () => {
      const donationId = await createDonation('FOOD');
      const detailId = await insertFood(db, donationId);
      const requestId = await coordinate(donationId);

      await inTransaction(async (verifier) => {
        const id = await insertVerification(verifier, donationId, {
          requestId,
        });
        await insertLine(verifier, id, { food: detailId, unit: 'KG' });
        await finalize(verifier, id);

        await inTransaction(async (editor) => {
          const edit = await startBlocked(
            editor,
            () =>
              editor`update donation_food_details set quantity = 9 where id = ${detailId}`,
          );
          await commitVerified(verifier, donationId);
          expect(await edit.outcome).toMatchObject({
            constraint_name: 'donation_food_details_verified_check',
          });
        });
      });
    });

    it('rejects a new item that races a finalizing verification', async () => {
      const { donationId, dropoffId, itemIds } = await createDropoffDonation(1);

      await inTransaction(async (verifier) => {
        const id = await insertVerification(verifier, donationId, {
          dropoffId,
        });
        await insertLine(verifier, id, { clothing: itemIds[0] });
        await finalize(verifier, id);

        await inTransaction(async (editor) => {
          const insert = await startBlocked(editor, () =>
            insertClothing(editor, donationId),
          );
          await commitVerified(verifier, donationId);
          expect(await insert.outcome).toMatchObject({
            constraint_name: 'donation_clothing_items_verified_check',
          });
        });
      });
    });

    it('rejects a receiver change that races a finalizing verification', async () => {
      const donationId = await createDonation('FOOD');
      const detailId = await insertFood(db, donationId);
      const requestId = await coordinate(donationId);

      await inTransaction(async (verifier) => {
        const id = await insertVerification(verifier, donationId, {
          requestId,
        });
        await insertLine(verifier, id, { food: detailId, unit: 'KG' });
        await finalize(verifier, id);

        await inTransaction(async (editor) => {
          const edit = await startBlocked(
            editor,
            () =>
              editor`update donations set receiver_organization_id = ${IDS.otherNgo} where id = ${donationId}`,
          );
          await commitVerified(verifier, donationId);
          expect(await edit.outcome).toMatchObject({
            constraint_name: 'donations_verified_lock_check',
          });
        });
      });
    });

    it('does not let another session add lines to an open verification', async () => {
      const { donationId, dropoffId, itemIds } = await createDropoffDonation(1);

      await inTransaction(async (verifier) => {
        const id = await insertVerification(verifier, donationId, {
          dropoffId,
        });
        await expectViolation(
          insertLine(db, id, { clothing: itemIds[0] }),
          'donation_verification_items_immutable_check',
        );
      });
    });

    it('makes a verification wait for an edit, then check the new unit', async () => {
      const donationId = await createDonation('FOOD');
      const detailId = await insertFood(db, donationId);
      const requestId = await insertRequest(donationId);

      await inTransaction(async (editor) => {
        await editor`update donation_food_details set unit = 'LITRE' where id = ${detailId}`;

        await inTransaction(async (verifier) => {
          let id = '';
          const insert = await startBlocked(verifier, async () => {
            id = await insertVerification(verifier, donationId, { requestId });
          });
          await editor`commit`;
          expect(await insert.outcome).toBeNull();
          await expectViolation(
            insertLine(verifier, id, { food: detailId, unit: 'KG' }),
            'donation_verification_items_unit_match_check',
          );
        });
      });
    });

    it('deadlocks when two writers skip the parent lock', async () => {
      const donationId = await createDonation('CLOTHING');
      const touch = (sql: Sql) =>
        sql`update donations set updated_at = now() where id = ${donationId}`;

      await inTransaction(async (first) => {
        await inTransaction(async (second) => {
          await insertClothing(first, donationId);
          await insertClothing(second, donationId);
          const firstUpdate = await startBlocked(first, () => touch(first));
          const secondError = await touch(second).then(
            () => null,
            (error: unknown) => error,
          );
          if (secondError) await second`rollback`;
          const errors = [await firstUpdate.outcome, secondError].filter(
            Boolean,
          );

          expect(errors).toEqual([expect.objectContaining({ code: '40P01' })]);
        });
      });
    });

    it('serializes writers that lock the donation FOR UPDATE first', async () => {
      const donationId = await createDonation('CLOTHING');
      const lock = (sql: Sql) =>
        sql`select id from donations where id = ${donationId} for update`;

      await inTransaction(async (first) => {
        await inTransaction(async (second) => {
          await lock(first);
          const waiting = await startBlocked(second, () => lock(second));
          await insertClothing(first, donationId);
          await first`update donations set updated_at = now() where id = ${donationId}`;
          await first`commit`;

          expect(await waiting.outcome).toBeNull();
          await insertClothing(second, donationId);
          await second`update donations set updated_at = now() where id = ${donationId}`;
          await second`commit`;
        });
      });
    });
  });

  /** Runs `work` on a dedicated connection inside an open transaction. */
  async function inTransaction(work: (tx: Sql) => Promise<void>) {
    const connection = await db.reserve();
    try {
      await connection`begin`;
      await work(connection);
    } finally {
      await connection`rollback`;
      connection.release();
    }
  }

  /**
   * Starts `query` and returns once PostgreSQL reports it waiting on a lock.
   * `outcome` resolves to the query's error, or null. It is wrapped so that
   * awaiting this function does not await the blocked query.
   */
  async function startBlocked(
    connection: Sql,
    query: () => PromiseLike<unknown>,
  ): Promise<{ outcome: Promise<unknown> }> {
    const [{ pid }] = await connection<{ pid: number }[]>`
      select pg_backend_pid() as pid`;
    const outcome = Promise.resolve(query()).then(
      () => null,
      (error: unknown) => error,
    );
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const [blocked] = await db`
        select 1 from pg_stat_activity
        where pid = ${pid} and wait_event_type = 'Lock'`;
      if (blocked) return { outcome };
      await new Promise((done) => setTimeout(done, 10));
    }
    throw new Error('Query never waited on a lock');
  }

  async function createDonation(
    category: Category,
    centerId: string | null = null,
    status = 'PUBLISHED',
  ): Promise<string> {
    const id = randomUUID();
    await db`
      insert into donations (
        id, donation_code, donor_organization_id, created_by_user_id, category,
        handover_method, receiver_organization_id, donor_location_id,
        donor_address_snapshot, donor_location, available_from,
        available_until, published_at, idempotency_key, status
      ) values (
        ${id}, ${id}, ${IDS.donor}, ${IDS.user}, ${category},
        ${centerId ? 'COLLECTION_CENTER_DROPOFF' : 'HOME_PICKUP'}, ${centerId},
        ${IDS.donorLocation}, '{}', 'SRID=4326;POINT(77 28)', now(),
        now() + interval '1 day', now(), ${id}, ${status}
      )`;
    return id;
  }

  /** A center donation with `itemCount` items of 10 PIECE and its drop-off. */
  async function createDropoffDonation(itemCount: number) {
    const donationId = await createDonation('CLOTHING', IDS.center);
    const itemIds: string[] = [];
    for (let index = 0; index < itemCount; index += 1) {
      itemIds.push(await insertClothing(db, donationId));
    }
    const dropoffId = await insertDropoff(donationId);
    await setDropoffStatus(db, dropoffId, 'PENDING_VERIFICATION');
    return { donationId, itemIds, dropoffId };
  }

  async function insertFood(
    sql: Sql,
    donationId: string,
    item: Item = {},
  ): Promise<string> {
    const [row] = await sql<{ id: string }[]>`
      insert into donation_food_details (
        donation_id, food_name, food_type, quantity, unit, prepared_at, use_by,
        storage_condition, dietary_type
      ) values (
        ${donationId}, 'n', 't', ${item.quantity ?? '10'},
        ${item.unit ?? 'KG'}, now(), now() + interval '2 hours',
        's', 'd'
      ) returning id`;
    return row.id;
  }

  async function insertClothing(
    sql: Sql,
    donationId: string,
    item: Item = {},
  ): Promise<string> {
    const sortOrder = Math.floor(Math.random() * 1_000_000) + 100;
    const [row] = await sql<{ id: string }[]>`
      insert into donation_clothing_items (
        donation_id, item_type, suitable_for, age_group, quantity, unit,
        condition, season, sort_order
      ) values (
        ${donationId}, 't', 's', 'a', ${item.quantity ?? '10'},
        ${item.unit ?? 'PIECE'}, 'c', 's', ${sortOrder}
      ) returning id`;
    return row.id;
  }

  async function insertPuja(
    sql: Sql,
    donationId: string,
    item: Item = {},
  ): Promise<string> {
    const [row] = await sql<{ id: string }[]>`
      insert into donation_puja_details (
        donation_id, material_type, material_name, quantity, unit, condition
      ) values (
        ${donationId}, 't', 'n', ${item.quantity ?? '10'},
        ${item.unit ?? 'KG'}, 'c'
      )
      returning id`;
    return row.id;
  }

  async function insertRequest(donationId: string): Promise<string> {
    const [row] = await db<{ id: string }[]>`
      insert into donation_requests (
        donation_id, receiver_organization_id, receiver_location_id,
        requested_by_user_id
      ) values (${donationId}, ${IDS.ngo}, ${IDS.ngoLocation}, ${IDS.user})
      returning id`;
    return row.id;
  }

  async function insertDropoff(
    donationId: string,
    centerId: string = IDS.center,
    locationId: string = IDS.centerLocation,
  ): Promise<string> {
    const [row] = await db<{ id: string }[]>`
      insert into donation_dropoffs (
        donation_id, collection_center_organization_id,
        collection_center_location_id
      ) values (${donationId}, ${centerId}, ${locationId})
      returning id`;
    return row.id;
  }

  /** Confirms an NGO request and records the NGO as the donation receiver. */
  async function coordinate(donationId: string): Promise<string> {
    const requestId = await insertRequest(donationId);
    await db`
      update donation_requests
      set status = 'COORDINATED', coordination_confirmed_at = now()
      where id = ${requestId}`;
    await db`
      update donations set receiver_organization_id = ${IDS.ngo}
      where id = ${donationId}`;
    return requestId;
  }

  /** A donation of one item, ready to be verified against its NGO request. */
  async function createCoordinated(category: Category, item: Item = {}) {
    const donationId = await createDonation(category);
    const insert = {
      FOOD: insertFood,
      CLOTHING: insertClothing,
      PUJA: insertPuja,
    }[category];
    const detailId = await insert(db, donationId, item);
    const requestId = await coordinate(donationId);
    const target: Line = { [category.toLowerCase()]: detailId };
    return { donationId, detailId, requestId, target };
  }

  function setStatus(sql: Sql, donationId: string, status: string) {
    return sql`update donations set status = ${status} where id = ${donationId}`;
  }

  /** Moves the donation to the status matching `outcome`, then commits. */
  async function commitVerified(
    tx: Sql,
    donationId: string,
    outcome: Outcome = 'FULLY_ACCEPTED',
  ): Promise<void> {
    await setStatus(tx, donationId, STATUS_FOR[outcome]);
    await tx`
      update donation_dropoffs
      set status = 'VERIFIED', arrived_at = coalesce(arrived_at, now())
      where donation_id = ${donationId} and status = 'PENDING_VERIFICATION'`;
    await tx`commit`;
  }

  function insertCertificate(sql: Sql, donationId: string) {
    return sql`
      insert into donation_certificates (donation_id, certificate_number, issued_at)
      values (
        ${donationId},
        'RG-CERT-2026-' || lpad(nextval('donation_certificate_number_seq')::text, 6, '0'),
        now()
      )`;
  }

  async function snapshotOf(verificationId: string): Promise<unknown> {
    const [row] = await db`
      select receiver_address_snapshot as snapshot
      from donation_verifications where id = ${verificationId}`;
    return row.snapshot as unknown;
  }

  async function setCity(locationId: string, city: string) {
    await db`update organization_locations set city = ${city} where id = ${locationId}`;
  }

  /** Locks and edits a location the way OrganizationsService.updateLocation does. */
  async function lockAndSetCity(tx: Sql, city: string) {
    await tx`select id from organizations where id = ${IDS.ngo} for update`;
    await tx`select id from organization_locations where id = ${IDS.ngoLocation} for update`;
    await tx`update organization_locations set city = ${city} where id = ${IDS.ngoLocation}`;
  }

  function setRequestStatus(sql: Sql, requestId: string, status: string) {
    return sql`
      update donation_requests
      set status = ${status}, coordination_deadline_at = now()
      where id = ${requestId}`;
  }

  function setDropoffStatus(sql: Sql, dropoffId: string, status: string) {
    return sql`
      update donation_dropoffs set status = ${status}, arrived_at = now()
      where id = ${dropoffId}`;
  }

  async function insertUnit(
    category: Category,
    value: string,
    precision: number,
  ): Promise<string> {
    const [row] = await db<{ id: string }[]>`
      insert into donation_catalog_options
        (category, field_key, value, label, quantity_precision)
      values (${category}, 'unit', ${value}, ${value}, ${precision})
      returning id`;
    return row.id;
  }

  function moveDonation(sql: Sql, donationId: string) {
    return sql`
      update donations set receiver_organization_id = ${IDS.otherCenter}
      where id = ${donationId}`;
  }

  async function insertVerification(
    sql: Sql,
    donationId: string,
    source: Source,
    outcome: Outcome = 'FULLY_ACCEPTED',
  ): Promise<string> {
    const [row] = await sql<{ id: string }[]>`
      insert into donation_verifications (
        donation_id, donation_request_id, donation_dropoff_id,
        verified_by_user_id, outcome, verified_at
      ) values (
        ${donationId}, ${source.requestId ?? null},
        ${source.dropoffId ?? null}, ${IDS.user}, ${outcome}, now()
      ) returning id`;
    return row.id;
  }

  async function insertLine(
    sql: Sql,
    verificationId: string,
    line: Line,
  ): Promise<void> {
    const declared = line.declared ?? '10';
    const accepted = line.accepted ?? declared;
    const defaultReason =
      Number(accepted) === Number(declared) ? null : 'damaged';
    await sql`
      insert into donation_verification_items (
        verification_id, donation_food_detail_id, donation_clothing_item_id,
        donation_puja_detail_id, declared_quantity, accepted_quantity, unit,
        rejection_reason
      ) values (
        ${verificationId}, ${line.food ?? null}, ${line.clothing ?? null},
        ${line.puja ?? null}, ${declared}, ${accepted}, ${line.unit ?? 'PIECE'},
        ${line.reason === undefined ? defaultReason : line.reason}
      )`;
  }

  async function finalize(sql: Sql, verificationId: string): Promise<void> {
    await sql`
      update donation_verifications set finalized_at = now()
      where id = ${verificationId}`;
  }

  /** The service sequence: lock, verification, lines, finalize, status, commit. */
  async function verify(
    donationId: string,
    source: Source,
    lines: Line[],
    outcome: Outcome = 'FULLY_ACCEPTED',
  ): Promise<string> {
    let id = '';
    await inTransaction(async (tx) => {
      await tx`select id from donations where id = ${donationId} for update`;
      id = await insertVerification(tx, donationId, source, outcome);
      for (const line of lines) await insertLine(tx, id, line);
      await finalize(tx, id);
      await commitVerified(tx, donationId, outcome);
    });
    return id;
  }

  /** A pickup donation verified against its coordinated NGO request. */
  async function createVerifiedFood() {
    const donationId = await createDonation('FOOD');
    const detailId = await insertFood(db, donationId);
    const requestId = await coordinate(donationId);
    const verificationId = await verify(donationId, { requestId }, [
      { food: detailId, unit: 'KG' },
    ]);
    return { donationId, detailId, requestId, verificationId };
  }

  /** A verified center donation with two items. */
  async function createVerifiedDropoff() {
    const donation = await createDropoffDonation(2);
    const verificationId = await verify(
      donation.donationId,
      { dropoffId: donation.dropoffId },
      donation.itemIds.map((clothing) => ({ clothing })),
    );
    return { ...donation, verificationId };
  }
});

async function expectViolation(
  query: PromiseLike<unknown>,
  constraint: string,
): Promise<void> {
  await expect(Promise.resolve(query)).rejects.toMatchObject({
    constraint_name: constraint,
  });
}

/** Applies the real migration files, optionally stopping after `lastIndex`. */
async function runMigrations(url: string, lastIndex?: number): Promise<void> {
  const client = postgres(url, { max: 1, onnotice: () => {} });
  const folder = mkdtempSync(join(tmpdir(), 'resqgrid-migrations-'));
  try {
    cpSync(MIGRATIONS, folder, { recursive: true });
    if (lastIndex !== undefined) {
      const journalPath = join(folder, 'meta/_journal.json');
      const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as {
        entries: { idx: number }[];
      };
      journal.entries = journal.entries.filter(({ idx }) => idx <= lastIndex);
      writeFileSync(journalPath, JSON.stringify(journal));
    }
    await migrate(drizzle(client), { migrationsFolder: folder });
  } finally {
    rmSync(folder, { recursive: true, force: true });
    await client.end({ timeout: 5 });
  }
}

async function seedBeforeDonationMigration(db: Sql): Promise<void> {
  await db`
    insert into users (id, full_name, phone, email, password_hash) values
      (${IDS.user}, 'Donation IT', '+14155557001', 'donation.it@resqgrid.test', 'h'),
      (${IDS.eventActorUser}, 'Event Actor', '+14155557002', 'donation.actor@resqgrid.test', 'h')`;
  await db`
    insert into organizations (id, name, type, capability, status, created_by_user_id) values
      (${IDS.donor}, 'Donor', 'RESTAURANT', 'DONATE', 'ACTIVE', ${IDS.user}),
      (${IDS.ngo}, 'NGO', 'NGO', 'RECEIVE', 'ACTIVE', ${IDS.user}),
      (${IDS.center}, 'Center', 'COLLECTION_CENTER', 'RECEIVE', 'PENDING_VERIFICATION', ${IDS.user})`;
}

/** Units are matched per category; donations are refused without them. */
async function seedUnits(db: Sql): Promise<void> {
  const units: [Category, string, number, boolean?][] = [
    ['FOOD', 'KG', 3],
    ['FOOD', 'LITRE', 1],
    ['CLOTHING', 'KG', 3],
    ['CLOTHING', 'METRE', 1],
    ['PUJA', 'KG', 3],
    ['PUJA', 'LITRE', 3],
    ['PUJA', 'GRAM', 0],
  ];
  for (const category of ['FOOD', 'CLOTHING', 'PUJA'] as const) {
    for (const unit of ['PIECE', 'PAIR', 'SET'])
      units.push([category, unit, 0]);
    units.push([category, 'CRATE', 0, false]);
  }
  for (const [category, unit, precision, active = true] of units) {
    await db`
      insert into donation_catalog_options
        (category, field_key, value, label, quantity_precision, is_active)
      values (${category}, 'unit', ${unit}, ${unit}, ${precision}, ${active})`;
  }
}

async function seedAfterDonationMigration(db: Sql): Promise<void> {
  await db`
    insert into organizations (id, name, type, capability, status, created_by_user_id) values
      (${IDS.otherNgo}, 'Other NGO', 'NGO', 'RECEIVE', 'ACTIVE', ${IDS.user}),
      (${IDS.otherCenter}, 'Other Center', 'COLLECTION_CENTER', 'RECEIVE', 'ACTIVE', ${IDS.user}),
      (${IDS.eventActorOrg}, 'Actor Org', 'HOTEL', 'DONATE', 'ACTIVE', ${IDS.user})`;
  await seedUnits(db);
  const locations: [string, string][] = [
    [IDS.donorLocation, IDS.donor],
    [IDS.ngoLocation, IDS.ngo],
    [IDS.centerLocation, IDS.center],
    [IDS.centerSecondLocation, IDS.center],
    [IDS.otherNgoLocation, IDS.otherNgo],
    [IDS.otherCenterLocation, IDS.otherCenter],
  ];
  for (const [id, organizationId] of locations) {
    await db`
      insert into organization_locations (
        id, organization_id, name, address_line1, city, state, postal_code,
        country, location
      ) values (
        ${id}, ${organizationId}, 'n', 'a', 'c', 's', 'p', 'IN',
        'SRID=4326;POINT(77 28)'
      )`;
  }
}
