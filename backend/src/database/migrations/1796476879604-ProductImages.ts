import { MigrationInterface, QueryRunner } from "typeorm";

export class ProductImages1796476879604 implements MigrationInterface {
    name = 'ProductImages1796476879604'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "products" ADD "image_file_id" uuid`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "products" DROP COLUMN "image_file_id"`);
    }

}
