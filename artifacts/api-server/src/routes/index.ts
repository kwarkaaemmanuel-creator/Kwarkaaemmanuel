import { Router, type IRouter } from "express";
import healthRouter from "./health";
import assistantRouter from "./assistant";
import eventsRouter from "./events";
import tasksRouter from "./tasks";
import transactionsRouter from "./transactions";
import messagesRouter from "./messages";
import preferencesRouter from "./preferences";
import dashboardRouter from "./dashboard";
import stocksRouter from "./stocks";
import watchlistRouter from "./watchlist";
import onboardingRouter from "./onboarding";

const router: IRouter = Router();

router.use(assistantRouter);
router.use(eventsRouter);
router.use(tasksRouter);
router.use(transactionsRouter);
router.use(messagesRouter);
router.use(preferencesRouter);
router.use(dashboardRouter);
router.use(stocksRouter);
router.use(watchlistRouter);
router.use(onboardingRouter);

export { healthRouter };
export default router;
