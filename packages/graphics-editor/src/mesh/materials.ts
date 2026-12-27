export function removeMaterialSlot(
  materialSlots: string[],
  faceMaterials: number[] | undefined,
  index: number,
): { materialSlots: string[]; faceMaterials?: number[] } {
  if (!Number.isInteger(index) || index < 0 || index >= materialSlots.length)
    return { materialSlots, faceMaterials };
  const next = materialSlots.filter((_, slot) => slot !== index);
  if (!next.length) return { materialSlots: next, faceMaterials: undefined };
  return {
    materialSlots: next,
    faceMaterials: faceMaterials?.map(material => {
      if (material === index) return 0;
      return material > index ? material - 1 : material;
    }),
  };
}
