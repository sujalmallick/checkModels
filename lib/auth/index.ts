import NextAuth from "next-auth";
import GitHub from "next-auth/providers/github";
import {
  assertSameOrigin,
  isAllowlistedGithubId,
  verifyAdminSession as verifyAdminSessionWithGetter,
  type AdminAuthResult,
} from "./guards";

export { assertSameOrigin, isAllowlistedGithubId, type AdminAuthResult };

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [
    GitHub({
      clientId: process.env.AUTH_GITHUB_ID ?? "",
      clientSecret: process.env.AUTH_GITHUB_SECRET ?? "",
    }),
  ],
  session: {
    strategy: "jwt",
    maxAge: 3600,
  },
  cookies: {
    sessionToken: {
      name:
        process.env.NODE_ENV === "production"
          ? "__Secure-authjs.session-token"
          : "authjs.session-token",
      options: {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        secure: process.env.NODE_ENV === "production",
        maxAge: 3600,
      },
    },
  },
  callbacks: {
    async signIn({ profile }) {
      const id = profile && "id" in profile ? String(profile.id) : null;
      return isAllowlistedGithubId(id);
    },
    async jwt({ token, profile }) {
      if (profile && "id" in profile) {
        token.githubId = String(profile.id);
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user && typeof token.githubId === "string") {
        (session.user as { githubId?: string }).githubId = token.githubId;
      }
      return session;
    },
  },
});

export async function verifyAdminSession(
  getSession: () => Promise<{
    user?: { githubId?: string | null };
  } | null> = auth as () => Promise<{
    user?: { githubId?: string | null };
  } | null>,
): Promise<AdminAuthResult> {
  return verifyAdminSessionWithGetter(getSession);
}
