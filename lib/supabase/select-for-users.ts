type SelectResult = { data: unknown[] | null; error: { message: string } | null };

/** Ids travel in the address of the request; 150 keep it below 6 kB. */
const GROUP_SIZE = 150;

/** Reads the rows of many people in groups. Throws when a group cannot be read: a gap would look like "no row". */
export async function selectForUsers<Row>(
  userIds: string[],
  select: (group: string[]) => PromiseLike<SelectResult>,
): Promise<Row[]> {
  const rows: Row[] = [];
  for (let start = 0; start < userIds.length; start += GROUP_SIZE) {
    const { data, error } = await select(userIds.slice(start, start + GROUP_SIZE));
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as Row[]));
  }
  return rows;
}
