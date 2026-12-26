"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { MangoSanthaReader } from "@/components/practice/mango-santha-reader";

export default function MangoSanthaPreviewPage() {
  const router = useRouter();
  return (
    <MangoSanthaReader
      onClose={() => router.push("/practice")}
      onOpenPractice={() => router.push("/practice?tab=practice")}
    />
  );
}
