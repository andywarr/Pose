import * as poseDetection from "@tensorflow-models/pose-detection";

export class PoseController {
  constructor(videoElementId, videoWidth, videoHeight) {
    this.video = document.getElementById(videoElementId);
    this.videoWidth = videoWidth;
    this.videoHeight = videoHeight;
    this.detector = null;
    this.isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    this.shoulderThreshold = 0.28;
    this.wristThreshold = 0.18;
    this.turnThresholdYOffset = 14; // Pixels (wrist Y < shoulder Y + offset)
    this.lastPose = null;

    // Continuous background pose tracking state (decoupled from render FPS)
    this.isTracking = false;
    this.smoothedSteer = 0;
    this.latestInput = {
      steer: 0,
      brake: false,
      direction: "none",
      leftActive: false,
      rightActive: false,
    };
  }

  async setupCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error(
        "Browser API navigator.mediaDevices.getUserMedia not available"
      );
    }
    this.video.width = this.videoWidth;
    this.video.height = this.videoHeight;

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: "user",
        width: this.isMobile ? undefined : this.videoWidth,
        height: this.isMobile ? undefined : this.videoHeight,
      },
    });
    this.video.srcObject = stream;

    return new Promise((resolve) => {
      this.video.onloadedmetadata = () => resolve(this.video);
    });
  }

  async initialize() {
    if (this.detector && this.video?.srcObject) {
      return; // Already initialized
    }
    await this.setupCamera();
    await this.video.play();
    this.detector = await poseDetection.createDetector(
      poseDetection.SupportedModels.MoveNet,
      { modelType: poseDetection.movenet.modelType.SINGLEPOSE_LIGHTNING }
    );
  }

  isReady() {
    return Boolean(this.detector && this.video && !this.video.paused);
  }

  async estimateCurrentPose() {
    if (!this.detector || !this.video || this.video.paused || this.video.ended) {
      this.lastPose = null;
      return null;
    }
    try {
      const poses = await this.detector.estimatePoses(this.video, {
        flipHorizontal: false,
      });
      this.lastPose = poses && poses.length > 0 ? poses[0] : null;
      return this.lastPose;
    } catch (error) {
      console.error("Error during pose estimation:", error);
      this.lastPose = null;
      return null;
    }
  }

  async getCurrentPose() {
    return await this.estimateCurrentPose();
  }

  computeInputFromPose(pose) {
    let rawSteer = 0;
    let leftActive = false;
    let rightActive = false;
    let brake = false;

    if (pose && pose.keypoints) {
      const keypoints = pose.keypoints;
      const leftShoulder = keypoints.find((k) => k.name === "left_shoulder");
      const rightShoulder = keypoints.find((k) => k.name === "right_shoulder");
      const leftWrist = keypoints.find((k) => k.name === "left_wrist");
      const rightWrist = keypoints.find((k) => k.name === "right_wrist");

      let leftStrength = 0;
      let rightStrength = 0;

      if (
        leftShoulder &&
        leftShoulder.score > this.shoulderThreshold &&
        leftWrist &&
        leftWrist.score > this.wristThreshold
      ) {
        const lift = leftShoulder.y + this.turnThresholdYOffset - leftWrist.y;
        if (lift > 0) {
          leftActive = true;
          // Smoothly ramps from gentle carve (0.55) to full hard carve (1.0) based on hand height
          leftStrength = Math.min(1, 0.55 + (lift / 55) * 0.45);
        }
      }

      if (
        rightShoulder &&
        rightShoulder.score > this.shoulderThreshold &&
        rightWrist &&
        rightWrist.score > this.wristThreshold
      ) {
        const lift = rightShoulder.y + this.turnThresholdYOffset - rightWrist.y;
        if (lift > 0) {
          rightActive = true;
          rightStrength = Math.min(1, 0.55 + (lift / 55) * 0.45);
        }
      }

      if (leftActive && rightActive) {
        // Raising both hands checks speed / brakes
        brake = true;
        rawSteer = (rightStrength - leftStrength) * 0.4;
      } else if (leftActive) {
        rawSteer = -leftStrength;
      } else if (rightActive) {
        rawSteer = rightStrength;
      }
    }

    // Light temporal smoothing so MoveNet jitter never causes jerky board wobble
    this.smoothedSteer = this.smoothedSteer * 0.32 + rawSteer * 0.68;
    if (Math.abs(this.smoothedSteer) < 0.05) this.smoothedSteer = 0;

    let direction = "none";
    if (brake) direction = "brake";
    else if (this.smoothedSteer < -0.15) direction = "left";
    else if (this.smoothedSteer > 0.15) direction = "right";

    return {
      steer: this.smoothedSteer,
      brake,
      direction,
      leftActive,
      rightActive,
    };
  }

  startTracking() {
    if (this.isTracking || !this.isReady()) return;
    this.isTracking = true;

    const tick = async () => {
      if (!this.isTracking) return;
      const pose = await this.estimateCurrentPose();
      this.latestInput = this.computeInputFromPose(pose);
      if (this.isTracking) {
        // Yield briefly to keep main thread & canvas rendering silky smooth
        setTimeout(tick, 16);
      }
    };

    tick();
  }

  stopTracking() {
    this.isTracking = false;
    this.smoothedSteer = 0;
    this.latestInput = {
      steer: 0,
      brake: false,
      direction: "none",
      leftActive: false,
      rightActive: false,
    };
  }

  getLatestInput() {
    return this.latestInput;
  }

  dispose() {
    this.stopTracking();
    if (this.detector) {
      this.detector.dispose();
      this.detector = null;
    }
    if (this.video && this.video.srcObject) {
      this.video.srcObject.getTracks().forEach((track) => track.stop());
      this.video.srcObject = null;
    }
  }
}
