declare global {
  namespace Express {
    interface Request {
      user?: {
        id: number;
        email: string;
        displayName: string | null;
      };
    }
  }
}

export {};
