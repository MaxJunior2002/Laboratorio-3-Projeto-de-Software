import { Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { TransactionType, transactionKindOf } from "./transaction-kind";

interface MovementData {
  type: TransactionType;
  walletId: string;
  amount: number;
  reason?: string;
  relatedWalletId?: string;
  advantageId?: string;
  redemptionCode?: string;
}

/**
 * Especialista da informação sobre carteiras (GRASP Information Expert):
 * concentra saldo, débitos, créditos, registro de movimentações e extrato,
 * em vez de cada caso de uso manipular o saldo diretamente.
 */
@Injectable()
export class WalletsService {
  constructor(private readonly prisma: PrismaService) {}

  async findIdByUserId(userId: string) {
    const wallet = await this.prisma.wallet.findUnique({
      where: { userId },
      select: { id: true },
    });
    return wallet?.id ?? null;
  }

  /** Debita a origem e credita o destino, registrando as duas movimentações. */
  async transfer(
    transaction: Prisma.TransactionClient,
    fromWalletId: string,
    toWalletId: string,
    amount: number,
    reason: string,
  ) {
    await this.registerMovement(transaction, {
      type: "TRANSFER_SENT",
      walletId: fromWalletId,
      relatedWalletId: toWalletId,
      amount,
      reason,
    });
    await this.registerMovement(transaction, {
      type: "TRANSFER_RECEIVED",
      walletId: toWalletId,
      relatedWalletId: fromWalletId,
      amount,
      reason,
    });
  }

  /** Desconta o custo da vantagem e registra o resgate com seu código. */
  redeem(
    transaction: Prisma.TransactionClient,
    walletId: string,
    advantage: { id: string; description: string; costInCoins: number },
    redemptionCode: string,
  ) {
    return this.registerMovement(transaction, {
      type: "REDEMPTION",
      walletId,
      amount: advantage.costInCoins,
      reason: advantage.description,
      advantageId: advantage.id,
      redemptionCode,
    });
  }

  async getStatement(userId: string) {
    const wallet = await this.prisma.wallet.findUnique({
      where: { userId },
      select: {
        balance: true,
        transactions: {
          orderBy: { createdAt: "desc" },
          take: 100,
          select: {
            id: true,
            type: true,
            amount: true,
            reason: true,
            redemptionCode: true,
            consumedAt: true,
            createdAt: true,
            advantage: { select: { description: true } },
          },
        },
      },
    });
    if (!wallet) {
      throw new NotFoundException("Carteira não encontrada.");
    }
    return wallet;
  }

  private async registerMovement(
    transaction: Prisma.TransactionClient,
    data: MovementData,
  ) {
    await transactionKindOf(data.type).applyTo(
      transaction,
      data.walletId,
      data.amount,
    );
    return transaction.transaction.create({ data });
  }
}
