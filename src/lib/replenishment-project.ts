/** Star Action Figures. The replenishment report is limited to this project. */
export const REPLENISHMENT_PROJECT_ID = "aba857d1-e0c4-4240-9f51-87156ef19a8b";

/** Star Action Figures pairs a product with its *NON MINT* twin. Other stores use colour names. */
export function usesMintGrouping(projectId: string) {
  return projectId === REPLENISHMENT_PROJECT_ID;
}
