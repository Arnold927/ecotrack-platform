import { NextResponse, type NextRequest } from 'next/server';

/** Passes the address being opened to the app layout, which checks that the person's role may open it. */
export function middleware(req: NextRequest) {
  const headers = new Headers(req.headers);
  headers.set('x-pathname', req.nextUrl.pathname);
  return NextResponse.next({ request: { headers } });
}

export const config = { matcher: ['/((?!_next/static|_next/image|api/|icons/|favicon.ico|sw.js).*)'] };
