import { TooltipProvider } from "@/components/ui/tooltip";
import { createRoot } from "react-dom/client";
import { connectBackground } from "../../src/transport";
import { Options } from "../../src/options";
import "../../src/styles.css";
connectBackground();
createRoot(document.getElementById("root")!).render(<TooltipProvider delay={300} closeDelay={150} timeout={0}><Options /></TooltipProvider>);
