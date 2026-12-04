import { MigrationInterface, QueryRunner } from "typeorm";

export class Phase31796380449028 implements MigrationInterface {
    name = 'Phase31796380449028'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "deposit_plan_lines" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "plan_date" date NOT NULL, "distributor_id" uuid NOT NULL, "so_user_id" uuid, "planned_amount" bigint NOT NULL, "method" character varying(12), "demand" jsonb NOT NULL DEFAULT '[]', "order_id" uuid, "note" character varying, "missed_reason" character varying, "entered_by" uuid NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_1328b132265759cbfcb518bd9ce" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_f8ebfec90967334f8c0daadf3e" ON "deposit_plan_lines" ("plan_date") `);
        await queryRunner.query(`CREATE INDEX "IDX_6c4cdf0c799e192362f76fa2d9" ON "deposit_plan_lines" ("so_user_id") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_2411401791eff1ab741cbfe6f8" ON "deposit_plan_lines" ("plan_date", "distributor_id") `);
        await queryRunner.query(`ALTER TABLE "stock_docs" ADD "distributor_id" uuid`);
        await queryRunner.query(`ALTER TABLE "stock_docs" ALTER COLUMN "depot_id" DROP NOT NULL`);
        await queryRunner.query(`ALTER TABLE "deposit_plan_lines" ADD CONSTRAINT "fk_deposit_plan_lines_distributor_id" FOREIGN KEY ("distributor_id") REFERENCES "distributors"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "deposit_plan_lines" ADD CONSTRAINT "fk_deposit_plan_lines_order_id" FOREIGN KEY ("order_id") REFERENCES "primary_orders"("id") ON DELETE SET NULL ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "deposit_plan_lines" DROP CONSTRAINT "fk_deposit_plan_lines_order_id"`);
        await queryRunner.query(`ALTER TABLE "deposit_plan_lines" DROP CONSTRAINT "fk_deposit_plan_lines_distributor_id"`);
        await queryRunner.query(`ALTER TABLE "stock_docs" ALTER COLUMN "depot_id" SET NOT NULL`);
        await queryRunner.query(`ALTER TABLE "stock_docs" DROP COLUMN "distributor_id"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_2411401791eff1ab741cbfe6f8"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_6c4cdf0c799e192362f76fa2d9"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_f8ebfec90967334f8c0daadf3e"`);
        await queryRunner.query(`DROP TABLE "deposit_plan_lines"`);
    }

}
