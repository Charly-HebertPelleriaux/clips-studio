import type { Metadata } from "next";
import ClipsBoard from "@/components/clips/ClipsBoard";
import { PRODUCT } from "@/config/product";

export const metadata: Metadata = {
  title: `Clips — ${PRODUCT.name}`,
};

export default function ClipsPage() {
  return <ClipsBoard />;
}
