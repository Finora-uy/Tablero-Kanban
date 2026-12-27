// API del tablero para agentes (Vercel Function). vercel.json manda acá todo /api/v1/…
// Variables: NEXT_PUBLIC_SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY (las mismas de los recordatorios).
// Guía de uso: docs/api-tablero.md
import { atender } from '../servidor/rutas.js';

export const GET = atender;
export const POST = atender;
export const PATCH = atender;
