export type FrrRuleCheck = {
  category: string;
  ruleReference: string;
  treatment: string;
  haircutPercent?: number;
  needsMarketPrice?: boolean;
};

export function createDraftFrrClassification(assetType: string): FrrRuleCheck {
  if (assetType.toLowerCase().includes("listed")) {
    return {
      category: "Listed securities",
      ruleReference: "CAP 571N rule version pending MIC approval",
      treatment: "Use latest market value and apply rule-specific haircut",
      needsMarketPrice: true
    };
  }

  return {
    category: "Unclassified pending review",
    ruleReference: "CAP 571N rule version pending MIC approval",
    treatment: "Send to checker agents and MIC Finance"
  };
}
