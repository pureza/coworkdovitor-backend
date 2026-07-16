import { NotFoundError, ValidationError, translatePgError } from "../errors.js";
import type { Customer, CustomerDraft, CustomerPage, CustomerPatch } from "../models/customer.js";
import * as repo from "../repositories/customers.js";
import { isEmail } from "../validation.js";

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

export interface ListCustomersOptions {
  search?: string;
  limit?: number;
  offset?: number;
}

function normalizeLimit(raw: number | undefined): number {
  if (raw === undefined) return DEFAULT_LIMIT;
  if (!Number.isInteger(raw) || raw < 0) {
    throw new ValidationError("limit must be a non-negative integer");
  }
  return Math.min(Math.max(raw, 1), MAX_LIMIT);
}

function normalizeOffset(raw: number | undefined): number {
  if (raw === undefined) return 0;
  if (!Number.isInteger(raw) || raw < 0) {
    throw new ValidationError("offset must be a non-negative integer");
  }
  return raw;
}

export async function listCustomers(opts: ListCustomersOptions): Promise<CustomerPage> {
  const trimmed = opts.search?.trim();
  const search = trimmed ? trimmed : undefined;
  const limit = normalizeLimit(opts.limit);
  const offset = normalizeOffset(opts.offset);

  const { customers, total } = await repo.listCustomers({ search, limit, offset });
  return { customers, total, limit, offset };
}

export async function createCustomer(draft: CustomerDraft): Promise<Customer> {
  const name = draft.name.trim();
  if (name.length === 0) throw new ValidationError("name is required");
  if (!isEmail(draft.email)) throw new ValidationError("email must be a valid email address");

  try {
    return await repo.insertCustomer({ name, email: draft.email });
  } catch (err) {
    translatePgError(err);
  }
}

export async function updateCustomer(id: number, patch: CustomerPatch): Promise<Customer> {
  const next: CustomerPatch = {};
  if (patch.name !== undefined) {
    const name = patch.name.trim();
    if (name.length === 0) throw new ValidationError("name must not be empty");
    next.name = name;
  }
  if (patch.email !== undefined) {
    if (!isEmail(patch.email)) throw new ValidationError("email must be a valid email address");
    next.email = patch.email;
  }
  if (next.name === undefined && next.email === undefined) {
    throw new ValidationError("at least one of name or email must be provided");
  }

  let updated: Customer | null = null;
  try {
    updated = await repo.updateCustomer(id, next);
  } catch (err) {
    translatePgError(err);
  }
  if (updated === null) throw new NotFoundError("Customer not found");
  return updated;
}
