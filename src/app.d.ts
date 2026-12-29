declare global {
  namespace App {
    interface Locals {
      user: import('$lib/server/auth/session').SessionClaims | null;
    }
  }
}
export {};
