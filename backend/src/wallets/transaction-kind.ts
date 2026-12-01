import { BadRequestException } from "@nestjs/common";
import { Prisma } from "@prisma/client";

export type TransactionType =
  "SEMESTER_CREDIT" | "TRANSFER_SENT" | "TRANSFER_RECEIVED" | "REDEMPTION";

/**
 * Cada tipo de movimentação sabe como afeta o saldo da carteira. Os serviços
 * tratam todas as movimentações pela mesma interface (GRASP Polymorphism),
 * sem repetir a lógica de débito/crédito para cada caso de uso.
 */
export abstract class TransactionKind {
  constructor(readonly type: TransactionType) {}

  /** Aplica o efeito desta movimentação ao saldo da carteira. */
  abstract applyTo(
    transaction: Prisma.TransactionClient,
    walletId: string,
    amount: number,
  ): Promise<void>;
}

class CreditKind extends TransactionKind {
  async applyTo(
    transaction: Prisma.TransactionClient,
    walletId: string,
    amount: number,
  ) {
    await transaction.wallet.update({
      where: { id: walletId },
      data: { balance: { increment: amount } },
    });
  }
}

class DebitKind extends TransactionKind {
  constructor(
    type: TransactionType,
    private readonly insufficientBalanceMessage: string,
  ) {
    super(type);
  }

  async applyTo(
    transaction: Prisma.TransactionClient,
    walletId: string,
    amount: number,
  ) {
    const debit = await transaction.wallet.updateMany({
      where: { id: walletId, balance: { gte: amount } },
      data: { balance: { decrement: amount } },
    });
    if (debit.count !== 1) {
      throw new BadRequestException(this.insufficientBalanceMessage);
    }
  }
}

const TRANSACTION_KINDS: Record<TransactionType, TransactionKind> = {
  SEMESTER_CREDIT: new CreditKind("SEMESTER_CREDIT"),
  TRANSFER_RECEIVED: new CreditKind("TRANSFER_RECEIVED"),
  TRANSFER_SENT: new DebitKind(
    "TRANSFER_SENT",
    "Saldo insuficiente para realizar o envio.",
  ),
  REDEMPTION: new DebitKind(
    "REDEMPTION",
    "Saldo insuficiente para resgatar a vantagem.",
  ),
};

export function transactionKindOf(type: TransactionType): TransactionKind {
  return TRANSACTION_KINDS[type];
}
