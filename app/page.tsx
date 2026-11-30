import { UserButton } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import { authConfigured } from "../lib/config";
import Workspace from "./workspace";

export const dynamic = "force-dynamic";

export default async function Home() {
  const canSignIn = authConfigured();
  const userId = canSignIn ? (await auth()).userId : null;
  return <Workspace demo={!userId} canSignIn={canSignIn} accountControl={userId ? <UserButton /> : undefined} />;
}
