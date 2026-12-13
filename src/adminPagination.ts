export const paginate = <T,>(rows: T[], page: number) => rows.slice((page - 1) * 8, page * 8)
