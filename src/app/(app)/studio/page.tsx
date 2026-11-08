import type { Metadata } from "next";
import Studio from "@/components/studio/Studio";
import { PRODUCT } from "@/config/product";

export const metadata: Metadata = {
  title: `Studio — ${PRODUCT.name}`,
};

export default function StudioPage() {
  return <Studio />;
}
