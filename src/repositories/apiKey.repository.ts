import { VirtualApiKey } from '@prisma/client';
import { prisma } from '../db/prisma';

export const apiKeyRepository = {
  async findActiveByHash(keyHash: string): Promise<VirtualApiKey | null> {
    return prisma.virtualApiKey.findUnique({
      where: { keyHash },
    });
  },
};
