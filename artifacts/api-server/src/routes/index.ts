import { Router, type IRouter } from "express";
import healthRouter from "./health";
import assistantRouter from "./assistant";
import eventsRouter from "./events";
import tasksRouter from "./tasks";
import transactionsRouter from "./transactions";
import messagesRouter from "./messages";
import preferencesRouter from "./preferences";
import dashboardRouter from "./dashboard";

const router: IRouter = Router();

router.use(healthRouter);
router.use(assistantRouter);
router.use(eventsRouter);
router.use(tasksRouter);
router.use(transactionsRouter);
router.use(messagesRouter);
router.use(preferencesRouter);
router.use(dashboardRouter);

export default router;
