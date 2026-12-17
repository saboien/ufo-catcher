import './style.css';
import { SoundEngine } from './audio/SoundEngine';
import { InputManager } from './input/InputManager';
import { CranePhysics } from './physics/CranePhysics';
import { PhysicsWorld } from './physics/PhysicsWorld';
import { PrizeFactory } from './physics/PrizeFactory';
import { CabinetMesh } from './scene/CabinetMesh';
import { CameraRig } from './scene/CameraRig';
import { CraneMesh } from './scene/CraneMesh';
import { createEnvironment } from './scene/EnvironmentSetup';
import { StagePreset } from './types';
import { HudController } from './ui/HudController';

async function bootstrap(): Promise<void> {
  const container = document.getElementById('canvas-container')!;
  const env = createEnvironment(container);
  const cameraRig = new CameraRig(container);
  const sound = new SoundEngine();

  const physicsWorld = await PhysicsWorld.create();
  const cabinet = new CabinetMesh(env.scene);
  const craneMesh = new CraneMesh(env.scene);

  const crane = new CranePhysics(physicsWorld, {
    onClawActuate: (closing) => sound.playClawClick(closing),
    onTopStopShock: () => sound.playTopStopBump(),
  });

  let currentStagePreset: StagePreset = 'mix';
  let fullMachineMode = true;
  let hud: HudController;

  const applyFullMachineMode = (enabled: boolean): void => {
    fullMachineMode = enabled;
    cameraRig.setFullMachineMode(enabled);
    cabinet.setFullMachineMode(enabled, cameraRig.getPreset());
    hud.setFullMachineModeUi(enabled);
  };

  const toggleBrowserFullscreen = (): void => {
    if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
      if (!fullMachineMode) {
        applyFullMachineMode(true);
      }
      document.documentElement.requestFullscreen().catch(() => {});
    } else if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
  };

  document.addEventListener('fullscreenchange', () => {
    hud?.setBrowserFullscreenUi(Boolean(document.fullscreenElement));
  });

  const prizes = new PrizeFactory(physicsWorld, env.scene, (meta) => {
    cabinet.triggerCelebration();
    sound.playWinFanfare();
    hud.recordPrizeWon(meta);
  });
  prizes.spawnPreset(currentStagePreset);

  physicsWorld.onImpact((intensity) => {
    sound.playImpact(intensity);
  });

  const input = new InputManager(
    (connected) => {
      hud?.updateGamepadStatus(connected);
    },
    () => {
      sound.unlock();
    },
  );

  hud = new HudController(input, sound, {
    onInsertCoin: () => {
      sound.playCoin();
      crane.addCredit(1);
    },
    onCameraPreset: (preset) => {
      cameraRig.setPreset(preset);
      cabinet.setFullMachineMode(fullMachineMode, preset);
    },
    onFullMachineModeChange: (enabled) => {
      applyFullMachineMode(enabled);
    },
    onBrowserFullscreenToggle: () => {
      toggleBrowserFullscreen();
    },
    onTimeLimitChange: (seconds) => {
      crane.setPlayTimerDuration(seconds);
    },
    onControlModeChange: (mode) => {
      crane.setControlMode(mode);
    },
    onArmStrengthChange: (strength) => {
      crane.setArmStrength(strength);
    },
    onStagePresetChange: (preset) => {
      currentStagePreset = preset;
      prizes.spawnPreset(preset);
    },
    onRefillPrizes: () => {
      const added = prizes.refillPrizes(currentStagePreset, 6);
      if (added > 0) {
        sound.playClawClick(false);
      }
    },
    onResetStage: () => {
      prizes.spawnPreset(currentStagePreset);
    },
  });

  // Resize observer for responsive PC & smartphone orientation changes
  const handleResize = () => {
    const w = container.clientWidth;
    const h = container.clientHeight;
    env.resize(w, h);
    cameraRig.setAspect(w, h);
  };
  window.addEventListener('resize', handleResize);
  window.addEventListener('pointerdown', () => sound.unlock(), { once: true, passive: true });
  handleResize();
  applyFullMachineMode(true);

  hud.hideLoading();

  let liftingPrizeActive = false;
  let carriedLostTimer = 0;
  let lastTime = performance.now();
  const animate = (now: number) => {
    requestAnimationFrame(animate);
    const frameDt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;

    const inputState = input.poll();

    if (inputState.coinJustPressed) {
      sound.playCoin();
      crane.addCredit(1);
    }
    if (inputState.refillJustPressed) {
      const added = prizes.refillPrizes(currentStagePreset, 6);
      if (added > 0) {
        sound.playClawClick(false);
      }
    }
    if (inputState.resetJustPressed) {
      prizes.spawnPreset(currentStagePreset);
    }
    if (inputState.cameraToggleJustPressed) {
      const nextPreset = cameraRig.toggleFrontSide();
      cabinet.setFullMachineMode(fullMachineMode, nextPreset);
      hud.setActiveCameraBtn(nextPreset);
    }
    if (inputState.cameraCycleJustPressed) {
      const nextPreset = cameraRig.cyclePreset();
      cabinet.setFullMachineMode(fullMachineMode, nextPreset);
      hud.setActiveCameraBtn(nextPreset);
    }
    if (inputState.fullscreenJustPressed) {
      toggleBrowserFullscreen();
    }
    if (inputState.hudToggleJustPressed) {
      hud.toggleHudHidden();
    }

    crane.updateInput(inputState, frameDt);

    physicsWorld.step(frameDt, () => {
      crane.stepPhysics();
    });

    const telemetry = crane.getTelemetry();
    sound.updateMotor(telemetry.motorVelX, telemetry.motorVelZ, telemetry.motorVelY);

    craneMesh.sync(crane);
    prizes.updateAndCheckWins();

    // Dynamic BGM mood: shift to excited fever track while carrying a lifted prize
    if (telemetry.phase === 'LIFTING' || telemetry.phase === 'RETURNING') {
      const carrying = prizes.hasCarriedPrize(crane.headBody.translation());
      if (carrying) {
        carriedLostTimer = 0;
        if (!liftingPrizeActive) {
          liftingPrizeActive = true;
          sound.setBgmMood('excited', true);
        }
      } else if (liftingPrizeActive) {
        carriedLostTimer += frameDt;
        if (carriedLostTimer >= 0.14) {
          liftingPrizeActive = false;
          carriedLostTimer = 0;
          sound.setBgmMood('normal', true);
        }
      }
    } else if (liftingPrizeActive) {
      liftingPrizeActive = false;
      carriedLostTimer = 0;
      sound.setBgmMood('normal', false);
    }
    cabinet.update(
      frameDt,
      now / 1000,
      inputState.moveX,
      inputState.moveZ,
      inputState.catchHeld,
      inputState.cameraToggleJustPressed,
      crane.getCredits(),
    );
    cameraRig.update(frameDt);
    hud.update(crane.getCredits(), telemetry, crane.getControlMode());

    env.renderer.render(env.scene, cameraRig.camera);
  };

  requestAnimationFrame(animate);
}

bootstrap().catch((err) => {
  console.error('Failed to initialize UFO Catcher 3D:', err);
  const el = document.getElementById('loading-overlay');
  if (el) {
    el.innerHTML = `<div class="loader-card"><h2>初期化エラー</h2><p>${String(err)}</p></div>`;
  }
});
