import type { Metadata } from "next";
import Offers from "./Offers";

export const metadata: Metadata = { title: "Offres" };

export default function OffresPage() {
  return <Offers />;
}
