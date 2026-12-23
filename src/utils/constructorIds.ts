// Jolpica kept RB's code when the archive began a separate Racing Bulls record.
export function getArchiveConstructorId(season: string, id: string): string {
  return id === 'rb' && Number(season) >= 2025 ? 'racing_bulls' : id;
}
