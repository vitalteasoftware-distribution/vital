import { MigrationInterface, QueryRunner } from "typeorm";

export class Constraints1796374467971 implements MigrationInterface {
    name = 'Constraints1796374467971'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE UNIQUE INDEX "uq_depots_one_central" ON "depots" ("is_central") WHERE is_central`);
        await queryRunner.query(`ALTER TABLE "ledger_entries" ADD CONSTRAINT "ck_ledger_amounts" CHECK (debit >= 0 AND credit >= 0)`);
        await queryRunner.query(`ALTER TABLE "distributors" ADD CONSTRAINT "fk_distributors_zone_id" FOREIGN KEY ("zone_id") REFERENCES "zones"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "distributors" ADD CONSTRAINT "fk_distributors_so_user_id" FOREIGN KEY ("so_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "distributors" ADD CONSTRAINT "fk_distributors_depot_id" FOREIGN KEY ("depot_id") REFERENCES "depots"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "routes" ADD CONSTRAINT "fk_routes_distributor_id" FOREIGN KEY ("distributor_id") REFERENCES "distributors"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "routes" ADD CONSTRAINT "fk_routes_salesman_user_id" FOREIGN KEY ("salesman_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "shops" ADD CONSTRAINT "fk_shops_distributor_id" FOREIGN KEY ("distributor_id") REFERENCES "distributors"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "shops" ADD CONSTRAINT "fk_shops_route_id" FOREIGN KEY ("route_id") REFERENCES "routes"("id") ON DELETE SET NULL ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "users" ADD CONSTRAINT "fk_users_zone_id" FOREIGN KEY ("zone_id") REFERENCES "zones"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "users" ADD CONSTRAINT "fk_users_depot_id" FOREIGN KEY ("depot_id") REFERENCES "depots"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "users" ADD CONSTRAINT "fk_users_distributor_id" FOREIGN KEY ("distributor_id") REFERENCES "distributors"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "users" ADD CONSTRAINT "fk_users_supervisor_id" FOREIGN KEY ("supervisor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "devices" ADD CONSTRAINT "fk_devices_user_id" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "sessions" ADD CONSTRAINT "fk_sessions_user_id" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "sessions" ADD CONSTRAINT "fk_sessions_device_row_id" FOREIGN KEY ("device_row_id") REFERENCES "devices"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "product_prices" ADD CONSTRAINT "fk_product_prices_product_id" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "import_jobs" ADD CONSTRAINT "fk_import_jobs_created_by" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "import_jobs" DROP CONSTRAINT "fk_import_jobs_created_by"`);
        await queryRunner.query(`ALTER TABLE "product_prices" DROP CONSTRAINT "fk_product_prices_product_id"`);
        await queryRunner.query(`ALTER TABLE "sessions" DROP CONSTRAINT "fk_sessions_device_row_id"`);
        await queryRunner.query(`ALTER TABLE "sessions" DROP CONSTRAINT "fk_sessions_user_id"`);
        await queryRunner.query(`ALTER TABLE "devices" DROP CONSTRAINT "fk_devices_user_id"`);
        await queryRunner.query(`ALTER TABLE "users" DROP CONSTRAINT "fk_users_supervisor_id"`);
        await queryRunner.query(`ALTER TABLE "users" DROP CONSTRAINT "fk_users_distributor_id"`);
        await queryRunner.query(`ALTER TABLE "users" DROP CONSTRAINT "fk_users_depot_id"`);
        await queryRunner.query(`ALTER TABLE "users" DROP CONSTRAINT "fk_users_zone_id"`);
        await queryRunner.query(`ALTER TABLE "shops" DROP CONSTRAINT "fk_shops_route_id"`);
        await queryRunner.query(`ALTER TABLE "shops" DROP CONSTRAINT "fk_shops_distributor_id"`);
        await queryRunner.query(`ALTER TABLE "routes" DROP CONSTRAINT "fk_routes_salesman_user_id"`);
        await queryRunner.query(`ALTER TABLE "routes" DROP CONSTRAINT "fk_routes_distributor_id"`);
        await queryRunner.query(`ALTER TABLE "distributors" DROP CONSTRAINT "fk_distributors_depot_id"`);
        await queryRunner.query(`ALTER TABLE "distributors" DROP CONSTRAINT "fk_distributors_so_user_id"`);
        await queryRunner.query(`ALTER TABLE "distributors" DROP CONSTRAINT "fk_distributors_zone_id"`);
        await queryRunner.query(`ALTER TABLE "ledger_entries" DROP CONSTRAINT "ck_ledger_amounts"`);
        await queryRunner.query(`DROP INDEX "public"."uq_depots_one_central"`);
    }

}
