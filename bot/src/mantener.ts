// Mantiene activo el proyecto de Supabase (el plan gratis se pausa tras 7 días sin uso).
// Una consulta mínima con la clave pública: la RLS no deja leer filas sin sesión, así que responde [] y no expone datos.
export async function mantenerActivo(
  supabaseUrl: string,
  anonKey: string,
  fetcher: typeof fetch = fetch,
): Promise<number> {
  const res = await fetcher(`${supabaseUrl}/rest/v1/medicamento?select=id&limit=1`, {
    headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` },
  });
  if (!res.ok) throw new Error(`Supabase respondió ${res.status} al mantener activo el proyecto`);
  return res.status;
}
