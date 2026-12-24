import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  OneToMany,
} from 'typeorm';
import type { DocumentMeta } from '@ses/shared';
import { VersionEntity } from '../version/version.entity';

/**
 * 实体上持久化的文档元数据：覆盖 shared {@link DocumentMeta} 的全部已知字段
 * （`standardType` 保持为 `string` 以兼容既有库记录与宽松测试入参），并允许原样保留扩展字段。
 */
export type DocumentEntityMeta = Omit<DocumentMeta, 'standardType'> & {
  standardType: string;
  [key: string]: unknown;
};

@Entity('documents')
export class DocumentEntity {
  @PrimaryGeneratedColumn()
  id: number;

  /** 服务端生成的稳定身份；旧库启动时由 DocumentIdentityService 补齐。 */
  @Column({ type: 'varchar', nullable: true })
  uid: string | null;

  @Column()
  title: string;

  @Column({ type: 'simple-json' })
  meta: DocumentEntityMeta;

  @Column({ default: 'working_draft' })
  stage: string;

  @Column({ type: 'simple-json', nullable: true })
  content: Record<string, unknown> | null;

  /**
   * 修订号（乐观锁）：每次成功写入加 1，新文档与旧库已有文档均为 0。
   * 只能由 DocumentService.update 的条件 UPDATE 递增，客户端不能直接写入。
   */
  @Column({ type: 'integer', default: 0 })
  revision: number;

  /** 软删除时间；仅由 DocumentService 的回收站生命周期接口管理。 */
  @Column({ type: 'datetime', nullable: true })
  deletedAt: Date | null;

  @Column({ type: 'datetime', nullable: true })
  archivedAt: Date | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  @OneToMany(() => VersionEntity, (version) => version.document)
  versions: VersionEntity[];
}
