declare global {
  namespace Express {
    interface Request {
      user?: {
        id: number;
        email: string;
        displayName: string | null;
        passwordHash: string | null;
        googleSub: string | null;
        welcomedAt: Date | null;
        sessionVersion: number;
      };
    }
  }
}

export {};
