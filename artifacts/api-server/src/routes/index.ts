import { Router, type IRouter } from "express";
import healthRouter from "./health";
import tasksRouter from "./tasks";
import googleRouter from "./google";
import firstStepsRouter from "./firstSteps";
import anonymousSessionRouter from "./anonymousSession";
import profileRouter from "./profile";
import { sessionMiddleware } from "../lib/sessionMiddleware";

const router: IRouter = Router();

// Session bootstrap — must be first so it is always reachable without a session
router.use(anonymousSessionRouter);
router.use(healthRouter);

// All routes below this point have req.profileId set when a valid session cookie is present
router.use(sessionMiddleware);

router.use(profileRouter);
router.use(tasksRouter);
router.use(googleRouter);
router.use(firstStepsRouter);

export default router;
