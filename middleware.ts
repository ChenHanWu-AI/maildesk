import { NextResponse, type NextRequest } from 'next/server';
import { isLocalRequest } from './lib/local-guard';

export function middleware(req: NextRequest) {
  if (!isLocalRequest(req)) return new NextResponse('Local access only', { status: 403 });
  return NextResponse.next();
}
