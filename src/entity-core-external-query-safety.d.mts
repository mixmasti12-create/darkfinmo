export type EntityCoreExternalQueryPrivacyReason =
  | "email_address"
  | "authentication_secret"
  | "payment_card_number"
  | "government_identifier"
  | "personal_contact_or_location"
  | "personal_health_information"
  | "personal_financial_information"
  | "personal_minor_information"
  | "personal_special_category_information";

export interface EntityCoreExternalResearchQueryInspection {
  readonly allowed: boolean;
  readonly reasonCode: EntityCoreExternalQueryPrivacyReason | "invalid_query" | null;
}

export function inspectEntityCoreExternalResearchQuery(
  value: unknown,
): EntityCoreExternalResearchQueryInspection;

export function assertEntityCoreExternalResearchQuerySafe(value: unknown): true;

/** Screen compact social hashtag fields before they reach public providers. */
export function assertEntityCoreExternalResearchHashtagsSafe(value: unknown): true;
