import { clerkMiddleware } from "@clerk/nextjs/server";
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { authConfigured } from "./lib/config";

const clerk = clerkMiddleware();

export default function proxy(request: NextRequest, event: NextFetchEvent) {
  return authConfigured() ? clerk(request, event) : NextResponse.next();
}

export const config = { matcher: ["/", "/sign-in/:path*", "/api/aktive/:path*"] };
