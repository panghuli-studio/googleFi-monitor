import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import Markdown from "react-markdown"

import { Card, CardContent } from "@/components/ui/card"

export const metadata = { title: "Usage Monitor for Google Fi™ Privacy Policy" }

export default function PrivacyPage() {
  const policy = readFileSync(resolve(process.cwd(), "../docs/store/privacy.md"), "utf8")
  return (
    <main className="mx-auto max-w-3xl px-4 py-10 sm:px-8">
      <Card>
        <CardContent className="space-y-5 p-6 leading-7 sm:p-10 [&_h1]:text-2xl [&_h1]:font-semibold [&_h2]:pt-3 [&_h2]:text-lg [&_h2]:font-semibold [&_a]:text-(--brand-text) [&_a]:underline">
          <Markdown>{policy}</Markdown>
        </CardContent>
      </Card>
    </main>
  )
}
