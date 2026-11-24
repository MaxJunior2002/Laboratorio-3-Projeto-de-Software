import { Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { EmailService } from "../notifications/email.service";
import { WalletsService } from "../wallets/wallets.service";
import { CreateTransferDto } from "./dto/create-transfer.dto";

@Injectable()
export class ProfessorsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly walletsService: WalletsService,
    private readonly emailService: EmailService,
  ) {}

  async transferCoins(professorUserId: string, dto: CreateTransferDto) {
    const reason = dto.reason.trim();
    const [professor, professorWalletId, student] = await Promise.all([
      this.prisma.professor.findUnique({
        where: { userId: professorUserId },
        select: { institutionId: true },
      }),
      this.walletsService.findIdByUserId(professorUserId),
      this.prisma.student.findUnique({
        where: { id: dto.studentId },
        select: {
          id: true,
          name: true,
          institutionId: true,
          user: {
            select: { id: true, email: true, wallet: { select: { id: true } } },
          },
        },
      }),
    ]);
    if (!professor || !professorWalletId) {
      throw new NotFoundException("Carteira do professor não encontrada.");
    }
    const studentWalletId = student?.user.wallet?.id;
    if (!student || !studentWalletId) {
      throw new NotFoundException("Aluno ou carteira não encontrado(a).");
    }
    if (student.institutionId !== professor.institutionId) {
      throw new NotFoundException(
        "Aluno não encontrado na instituição do professor.",
      );
    }

    const notificationIds = await this.prisma.$transaction(
      async (transaction) => {
        await this.walletsService.transfer(
          transaction,
          professorWalletId,
          studentWalletId,
          dto.amount,
          reason,
        );
        return this.emailService.enqueue(transaction, [
          {
            recipient: student.user.email,
            subject: "Você recebeu moedas estudantis",
            text: `Olá, ${student.name}. Você recebeu ${dto.amount} moedas do seu professor. Motivo: ${reason}`,
          },
        ]);
      },
    );

    const notification = await this.emailService.dispatch(notificationIds);
    return {
      message: "Moedas enviadas com sucesso.",
      amount: dto.amount,
      studentId: student.id,
      notification,
    };
  }
}
