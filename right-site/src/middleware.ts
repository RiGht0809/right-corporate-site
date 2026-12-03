import { NextResponse, type NextRequest } from "next/server";

import { homeLaunchTime } from "./lib/home-launch";
const noCache = { "Cache-Control": "private, no-store, max-age=0" };

export function middleware(request: NextRequest) {
  const isHome = request.nextUrl.pathname === "/";
  if (Date.now() < homeLaunchTime) {
    return isHome
      ? NextResponse.next({ headers: noCache })
      : new NextResponse(null, { status: 404, headers: noCache });
  }
  if (!isHome || (request.method !== "GET" && request.method !== "HEAD")) {
    return NextResponse.next();
  }

  const home = request.nextUrl.clone();
  home.pathname = "/city-2027/index.html";
  home.search = "";
  return NextResponse.rewrite(home, { headers: { ...noCache, "x-right-home": "2027" } });
}

export const config = { matcher: ["/", "/city-2027/:path*"] };
