export type RootStackParams = {
  Welcome: undefined;
  /** A tab can be opened by its name, which is the key of its title. */
  Tabs: { screen: string } | undefined;
  Phone: undefined;
  Code: { phone: string };
  Register: { phone: string; code: string };
  Business: undefined;
  PaymentAccounts: undefined;
  Documents: undefined;
  Branches: undefined;
  /** Without an ID it adds a new branch. */
  Branch: { locationId?: string };
  Vehicles: undefined;
  Team: undefined;
  Catalogue: { locationId: string };
  Propose: undefined;
  NewOffer: { locationId: string; productId: string };
  Offer: { offerId: string };
  Stock: { offerId: string };
  Category: { categoryId: string };
  Product: { productId: string };
  Shop: { supplierId: string };
  Checkout: undefined;
  Addresses: undefined;
  /** Without an ID it adds a new address. */
  Address: { addressId?: string };
  Order: { orderId: string };
  Pay: { partId: string };
  Review: { partId: string; supplierName: string };
  NewComplaint: { partId: string };
  Complaint: { complaintId: string };
  Complaints: undefined;
  Refunds: undefined;
  Notices: undefined;
  Sale: { partId: string };
  Revise: { partId: string };
  Assign: { partId: string };
  HandOver: { partId: string };
  Return: { partId: string };
  SalesReport: undefined;
  ShopReviews: undefined;
  Job: { deliveryId: string };
  FinishJob: { deliveryId: string };
  FailJob: { deliveryId: string };
};
