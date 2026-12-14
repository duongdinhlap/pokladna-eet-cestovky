import { BedDouble, Bus, Car, Globe, Palmtree, Plane, ShieldCheck, Ship, Stamp, Tag, Ticket, TrainFront, type LucideIcon } from "lucide-react";

export const SERVICE_ICONS: Record<string, LucideIcon> = {
  palmtree: Palmtree, plane: Plane, bus: Bus, bed: BedDouble, shield: ShieldCheck, stamp: Stamp, tag: Tag,
  ticket: Ticket, car: Car, ship: Ship, globe: Globe, train: TrainFront,
};
export const iconFor = (k: string) => SERVICE_ICONS[k] || Tag;
