import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, IsNull, MoreThan, Repository } from 'typeorm';
import {
  AuthRepository,
  CredentialRecord,
  RefreshTokenRecord,
} from '../../common/contracts/repositories';
import { Id } from '../../common/contracts/views';
import { AuthCredentialEntity } from './entities/auth-credential.entity';
import { RefreshTokenEntity } from './entities/refresh-token.entity';

@Injectable()
export class TypeOrmAuthRepository implements AuthRepository {
  constructor(
    @InjectRepository(AuthCredentialEntity)
    private readonly credentials: Repository<AuthCredentialEntity>,
    @InjectRepository(RefreshTokenEntity)
    private readonly refreshTokens: Repository<RefreshTokenEntity>,
  ) {}

  async findCredentialByAccountId(
    accountId: Id,
    manager?: EntityManager,
  ): Promise<CredentialRecord | null> {
    const repo = manager ? manager.getRepository(AuthCredentialEntity) : this.credentials;
    const entity = await repo.findOne({ where: { accountId } });
    if (!entity) {
      return null;
    }
    return {
      accountId: entity.accountId,
      passwordHash: entity.passwordHash,
      hashAlgorithm: entity.hashAlgorithm,
      passwordUpdatedAt: entity.passwordUpdatedAt,
      failedLoginAttempts: entity.failedLoginAttempts,
      lockedUntil: entity.lockedUntil,
      lastLoginAt: entity.lastLoginAt,
      tokenVersion: entity.tokenVersion,
    };
  }

  async insertCredential(
    input: {
      accountId: Id;
      passwordHash: string;
      hashAlgorithm: string;
      passwordUpdatedAt: Date;
    },
    manager?: EntityManager,
  ): Promise<void> {
    const repo = manager ? manager.getRepository(AuthCredentialEntity) : this.credentials;
    const entity = repo.create({
      accountId: input.accountId,
      passwordHash: input.passwordHash,
      hashAlgorithm: input.hashAlgorithm,
      passwordUpdatedAt: input.passwordUpdatedAt,
      failedLoginAttempts: 0,
      lockedUntil: null,
      lastLoginAt: null,
      tokenVersion: 0,
    });
    await repo.save(entity);
  }

  async updateLoginState(
    accountId: Id,
    state: {
      failedLoginAttempts: number;
      lockedUntil: Date | null;
      lastLoginAt: Date | null;
    },
    manager?: EntityManager,
  ): Promise<void> {
    const repo = manager ? manager.getRepository(AuthCredentialEntity) : this.credentials;
    await repo.update(
      { accountId },
      {
        failedLoginAttempts: state.failedLoginAttempts,
        lockedUntil: state.lockedUntil,
        lastLoginAt: state.lastLoginAt,
      },
    );
  }

  async updatePasswordHash(
    accountId: Id,
    hash: string,
    algorithm: string,
    manager?: EntityManager,
  ): Promise<void> {
    const repo = manager ? manager.getRepository(AuthCredentialEntity) : this.credentials;
    await repo.update(
      { accountId },
      {
        passwordHash: hash,
        hashAlgorithm: algorithm,
        passwordUpdatedAt: new Date(),
      },
    );
  }

  async getTokenVersion(accountId: Id, manager?: EntityManager): Promise<number | null> {
    const repo = manager ? manager.getRepository(AuthCredentialEntity) : this.credentials;
    const entity = await repo.findOne({
      where: { accountId },
      select: ['accountId', 'tokenVersion'],
    });
    return entity ? entity.tokenVersion : null;
  }

  async bumpTokenVersion(accountId: Id, manager?: EntityManager): Promise<number> {
    const repo = manager ? manager.getRepository(AuthCredentialEntity) : this.credentials;
    await repo.increment({ accountId }, 'tokenVersion', 1);
    const updated = await repo.findOneOrFail({
      where: { accountId },
      select: ['accountId', 'tokenVersion'],
    });
    return updated.tokenVersion;
  }

  async insertRefreshToken(
    input: {
      accountId: Id;
      familyId: string;
      tokenHash: string;
      issuedAt: Date;
      expiresAt: Date;
    },
    manager?: EntityManager,
  ): Promise<Id> {
    const repo = manager ? manager.getRepository(RefreshTokenEntity) : this.refreshTokens;
    const entity = repo.create({
      accountId: input.accountId,
      familyId: input.familyId,
      tokenHash: input.tokenHash,
      issuedAt: input.issuedAt,
      expiresAt: input.expiresAt,
      revokedAt: null,
      replacedById: null,
    });
    const saved = await repo.save(entity);
    return saved.id;
  }

  async findRefreshTokenByHash(
    tokenHash: string,
    manager?: EntityManager,
  ): Promise<RefreshTokenRecord | null> {
    const repo = manager ? manager.getRepository(RefreshTokenEntity) : this.refreshTokens;
    const entity = await repo.findOne({ where: { tokenHash } });
    if (!entity) {
      return null;
    }
    return {
      id: entity.id,
      accountId: entity.accountId,
      familyId: entity.familyId,
      tokenHash: entity.tokenHash,
      issuedAt: entity.issuedAt,
      expiresAt: entity.expiresAt,
      revokedAt: entity.revokedAt,
      replacedById: entity.replacedById,
    };
  }

  async revokeRefreshToken(
    id: Id,
    replacedById?: Id,
    manager?: EntityManager,
  ): Promise<void> {
    const repo = manager ? manager.getRepository(RefreshTokenEntity) : this.refreshTokens;
    await repo.update(
      { id },
      {
        revokedAt: new Date(),
        ...(replacedById !== undefined ? { replacedById } : {}),
      },
    );
  }

  async revokeFamily(familyId: string, manager?: EntityManager): Promise<void> {
    const repo = manager ? manager.getRepository(RefreshTokenEntity) : this.refreshTokens;
    await repo.update({ familyId, revokedAt: IsNull() }, { revokedAt: new Date() });
  }

  async revokeAllForAccount(accountId: Id, manager?: EntityManager): Promise<void> {
    const repo = manager ? manager.getRepository(RefreshTokenEntity) : this.refreshTokens;
    await repo.update({ accountId, revokedAt: IsNull() }, { revokedAt: new Date() });
  }

}
