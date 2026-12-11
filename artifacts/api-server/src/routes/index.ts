import { Router, type IRouter } from "express";
import healthRouter from "./health";
import tasksRouter from "./tasks";
import googleRouter from "./google";
import firstStepsRouter from "./firstSteps";

const router: IRouter = Router();

router.use(healthRouter);
router.use(tasksRouter);
router.use(googleRouter);
router.use(firstStepsRouter);

export default router;
