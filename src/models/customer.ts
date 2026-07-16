export interface Customer {
  id: number;
  name: string;
  email: string;
  createdAt: string;
}

export interface CustomerDraft {
  name: string;
  email: string;
}

export interface CustomerPatch {
  name?: string;
  email?: string;
}

export interface CustomerPage {
  customers: Customer[];
  total: number;
  limit: number;
  offset: number;
}
