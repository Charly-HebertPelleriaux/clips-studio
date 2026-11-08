import type { Metadata } from "next";
import ImportPanel from "@/components/import/ImportPanel";
import { PRODUCT } from "@/config/product";

export const metadata: Metadata = {
  title: `Nouveau projet — ${PRODUCT.name}`,
};

export default function NewProjectPage() {
  return <ImportPanel />;
}
