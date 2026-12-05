import { MigrationInterface, QueryRunner } from "typeorm";

export class Phase51796446120389 implements MigrationInterface {
    name = 'Phase51796446120389'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "targets" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "month" character(7) NOT NULL, "level" character varying(12) NOT NULL, "ref_id" uuid, "kg" numeric(14,3) NOT NULL DEFAULT '0', "amount" bigint NOT NULL DEFAULT '0', "set_by" uuid NOT NULL, "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_87084f49e9de9dd6a3e83906584" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_3ddaf5d85918bc79ce2bb09c22" ON "targets" ("month", "level") `);
        await queryRunner.query(`CREATE TABLE "daily_reports" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "so_user_id" uuid NOT NULL, "report_date" date NOT NULL, "remarks" text, "snapshot" jsonb NOT NULL DEFAULT '{}', "submitted_at" TIMESTAMP WITH TIME ZONE NOT NULL, "zm_comment" text, "comment_by" uuid, "comment_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_9c061cec58b95e2cc8ed285db09" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_81acf991fa178d06b79bcdbb65" ON "daily_reports" ("so_user_id", "report_date") `);
        await queryRunner.query(`CREATE TABLE "tickets" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "ticket_no" character varying NOT NULL, "user_id" uuid NOT NULL, "category" character varying(12) NOT NULL, "subject" character varying(150) NOT NULL, "description" text NOT NULL, "status" character varying(12) NOT NULL DEFAULT 'open', "context" jsonb NOT NULL DEFAULT '{}', "screenshot_file_id" uuid, "rating" smallint, "assigned_to" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "resolved_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_343bc942ae261cf7a1377f48fd0" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_4e3c3787c6138011839f329637" ON "tickets" ("ticket_no") `);
        await queryRunner.query(`CREATE INDEX "IDX_2e445270177206a97921e46171" ON "tickets" ("user_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_12b901b34113688b4786368510" ON "tickets" ("status") `);
        await queryRunner.query(`CREATE TABLE "ticket_messages" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "ticket_id" uuid NOT NULL, "user_id" uuid NOT NULL, "body" text NOT NULL, "status" character varying(12), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_37beb692dedf7eccb4e519ccec1" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_75b3a5f421dbf7b73778da519c" ON "ticket_messages" ("ticket_id") `);
        await queryRunner.query(`CREATE TABLE "announcements" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "title" character varying(150) NOT NULL, "body" text NOT NULL, "audience" jsonb NOT NULL DEFAULT '{}', "expires_at" TIMESTAMP WITH TIME ZONE, "created_by" uuid NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_b3ad760876ff2e19d58e05dc8b0" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "announcement_reads" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "announcement_id" uuid NOT NULL, "user_id" uuid NOT NULL, "read_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_d82327e564612085a67f912bfae" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_633528237d6cee4418942ade0c" ON "announcement_reads" ("announcement_id", "user_id") `);
        await queryRunner.query(`CREATE TABLE "notifications" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "kind" character varying(40) NOT NULL, "params" jsonb NOT NULL DEFAULT '{}', "dedupe_key" character varying, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "read_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "UQ_1ce34a3c9fd97cd56bcb734ca9e" UNIQUE ("dedupe_key"), CONSTRAINT "PK_6a72c3c0f683f6462415e653c3a" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_5323ccd23482802bd9759e88ee" ON "notifications" ("user_id", "read_at") `);
        await queryRunner.query(`CREATE TABLE "territory_transfers" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "transfer_no" character varying NOT NULL, "from_distributor_id" uuid NOT NULL, "to_distributor_id" uuid NOT NULL, "details" jsonb NOT NULL, "shop_balance_total" bigint NOT NULL DEFAULT '0', "note" character varying, "created_by" uuid NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_2cf43c1c1fd97d2cbd2be6a08c6" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_5386cc8b0299d4ed30753c6461" ON "territory_transfers" ("transfer_no") `);
        await queryRunner.query(`ALTER TABLE "bill_discounts" ADD "claim_id" uuid`);
        await queryRunner.query(`ALTER TABLE "daily_reports" ADD CONSTRAINT "fk_daily_reports_so" FOREIGN KEY ("so_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "tickets" ADD CONSTRAINT "fk_tickets_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "ticket_messages" ADD CONSTRAINT "fk_ticket_messages_ticket" FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "ticket_messages" ADD CONSTRAINT "fk_ticket_messages_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "announcement_reads" ADD CONSTRAINT "fk_announcement_reads_announcement" FOREIGN KEY ("announcement_id") REFERENCES "announcements"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "notifications" ADD CONSTRAINT "fk_notifications_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "territory_transfers" ADD CONSTRAINT "fk_territory_transfers_from" FOREIGN KEY ("from_distributor_id") REFERENCES "distributors"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "territory_transfers" ADD CONSTRAINT "fk_territory_transfers_to" FOREIGN KEY ("to_distributor_id") REFERENCES "distributors"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "territory_transfers" DROP CONSTRAINT "fk_territory_transfers_to"`);
        await queryRunner.query(`ALTER TABLE "territory_transfers" DROP CONSTRAINT "fk_territory_transfers_from"`);
        await queryRunner.query(`ALTER TABLE "notifications" DROP CONSTRAINT "fk_notifications_user"`);
        await queryRunner.query(`ALTER TABLE "announcement_reads" DROP CONSTRAINT "fk_announcement_reads_announcement"`);
        await queryRunner.query(`ALTER TABLE "ticket_messages" DROP CONSTRAINT "fk_ticket_messages_user"`);
        await queryRunner.query(`ALTER TABLE "ticket_messages" DROP CONSTRAINT "fk_ticket_messages_ticket"`);
        await queryRunner.query(`ALTER TABLE "tickets" DROP CONSTRAINT "fk_tickets_user"`);
        await queryRunner.query(`ALTER TABLE "daily_reports" DROP CONSTRAINT "fk_daily_reports_so"`);
        await queryRunner.query(`ALTER TABLE "bill_discounts" DROP COLUMN "claim_id"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_5386cc8b0299d4ed30753c6461"`);
        await queryRunner.query(`DROP TABLE "territory_transfers"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_5323ccd23482802bd9759e88ee"`);
        await queryRunner.query(`DROP TABLE "notifications"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_633528237d6cee4418942ade0c"`);
        await queryRunner.query(`DROP TABLE "announcement_reads"`);
        await queryRunner.query(`DROP TABLE "announcements"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_75b3a5f421dbf7b73778da519c"`);
        await queryRunner.query(`DROP TABLE "ticket_messages"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_12b901b34113688b4786368510"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_2e445270177206a97921e46171"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_4e3c3787c6138011839f329637"`);
        await queryRunner.query(`DROP TABLE "tickets"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_81acf991fa178d06b79bcdbb65"`);
        await queryRunner.query(`DROP TABLE "daily_reports"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_3ddaf5d85918bc79ce2bb09c22"`);
        await queryRunner.query(`DROP TABLE "targets"`);
    }

}
