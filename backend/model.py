import os
import base64
import io
import hashlib
import random
from PIL import Image

try:
    import torch
    import torch.nn.functional as F
    from torchvision import transforms
    TORCH_AVAILABLE = True
except ImportError:
    TORCH_AVAILABLE = False
    raise ImportError("PyTorch not available. Please set PYTHONPATH to your torch installation or install torch.")

MODEL_PATH = os.path.join(os.path.dirname(__file__), 'foot_model_full.pth')
IMG_SIZE = 224

_model = None
_device = None

def load_model():
    global _model, _device
    if _model is not None:
        return True
    if not os.path.exists(MODEL_PATH):
        raise FileNotFoundError(f"Model not found at {MODEL_PATH}")
    _device = torch.device('cuda' if torch.cuda.is_available() else 'cpu')
    # The fix is right here:
    _model = torch.load(MODEL_PATH, map_location=_device, weights_only=False)
    _model.eval()
    print(f"✓ Real model loaded on {_device}")
    return True

def get_model():
    """Legacy wrapper for app.py – loads model and returns success boolean."""
    try:
        load_model()
        return True
    except Exception as e:
        print(f"Model load failed: {e}")
        return False
    
def preprocess_image(image_input):
    """
    Accepts either raw image bytes (used by infer_image) or an already-decoded
    PIL.Image (used by generate_heatmap, so Grad-CAM doesn't need to
    re-encode/decode the photo just to preprocess it a second time).
    """
    transform = transforms.Compose([
        transforms.Resize((IMG_SIZE, IMG_SIZE)),
        transforms.ToTensor(),
        transforms.Normalize(mean=[0.485, 0.456, 0.406],
                             std=[0.229, 0.224, 0.225])
    ])
    if isinstance(image_input, Image.Image):
        img = image_input.convert('RGB')
    else:
        img = Image.open(io.BytesIO(image_input)).convert('RGB')
    return transform(img).unsqueeze(0)

def infer_image(image_b64: str):
    """
    Real inference using trained PyTorch model.
    Returns dict with grade, zones, risk, recommendations.
    """
    load_model()  # ensures model is loaded

    # Decode base64
    raw = image_b64.split(',')[1] if ',' in image_b64 else image_b64
    img_bytes = base64.b64decode(raw)

    # Preprocess
    input_tensor = preprocess_image(img_bytes).to(_device)

    # Run model
    with torch.no_grad():
        outputs = _model(input_tensor)
        probs = torch.softmax(outputs, dim=1)
        pred_class = torch.argmax(outputs, dim=1).item()
        confidence = float(probs[0][pred_class] * 100)

    # Map class (0‑3) to grade (1‑4) and overall risk (0‑100)
    grade = pred_class + 1
    risk_map = {1: 20, 2: 50, 3: 80, 4: 95}
    overall_risk = risk_map.get(grade, 50)  # adjust if needed

    # Heuristic per‑zone scores (can be improved later)
    zones = {
        'heel': max(0, min(100, overall_risk - 5)),
        'ball': max(0, min(100, overall_risk + 2)),
        'arch': max(0, min(100, overall_risk)),
        'toe': max(0, min(100, overall_risk - 3))
    }

    # Probabilities for each grade
    probabilities = {
        f'Grade {i+1}': round(float(probs[0][i] * 100), 1)
        for i in range(4)
    }

    # Simple rule‑based recommendations
    recommendations = []
    if overall_risk > 70:
        recommendations.append({
            'action': 'Consult podiatrist',
            'detail': f'High risk (Grade {grade}). Schedule a foot exam soon.'
        })
    else:
        recommendations.append({
            'action': 'Continue monitoring',
            'detail': 'Your foot health appears stable. Keep up daily checks.'
        })

    grade_labels = [
        'Superficial ulcer risk',
        'Deep ulcer risk',
        'Deep ulcer with abscess',
        'Gangrene — critical'
    ]

    # Return image for heatmap generation (used later in app.py)
    img = Image.open(io.BytesIO(img_bytes)).convert('RGB')

    return {
        'grade': grade,
        'grade_label': grade_labels[pred_class],
        'confidence': confidence,
        'overall_risk': overall_risk,
        'zones': zones,
        'probabilities': probabilities,
        'recommendations': recommendations,
        'image_for_heatmap': img,
    }

# ========== Grad-CAM heatmap (replaces the old hardcoded-ellipse fake heatmap) ==========
#
# Grad-CAM ("Gradient-weighted Class Activation Mapping", Selvaraju et al.
# 2017) answers "which pixels made the model predict this class?" by looking
# at the model's LAST convolutional layer. That layer is the sweet spot: it's
# the last point in the network where spatial structure (which part of the
# image is which) still exists — everything after it (global pooling + the
# final Linear classifier) collapses space away into a flat class-score
# vector. So: hook that last conv layer, run a normal forward pass, then run
# a backward pass for just the predicted class's score, and look at how that
# layer reacted.


def _find_last_conv_layer(model):
    """
    Find the last nn.Conv2d in the model, to hook Grad-CAM into.

    This model was loaded with torch.load(..., weights_only=False), and there
    is no MobileNetV2 class defined anywhere in this codebase — the checkpoint
    is unpickled straight into whatever nn.Module structure it was originally
    saved with. That's almost certainly torchvision's MobileNetV2 (going by
    the classifier shape), but "almost certainly" isn't something to hardcode
    a `.features[-1]` lookup on. Instead, we walk every submodule the loaded
    object actually has via named_modules() — which recurses into the real,
    live object regardless of attribute names — and keep the last Conv2d we
    see. For a standard MobileNetV2 backbone this lands on the final 1x1 conv
    inside features[-1], the same layer most MobileNetV2 Grad-CAM examples
    use — but here it's discovered from the object itself, not assumed.
    """
    last_conv = None
    for _, module in model.named_modules():
        if isinstance(module, torch.nn.Conv2d):
            last_conv = module
    if last_conv is None:
        raise RuntimeError(
            "Grad-CAM: no nn.Conv2d layer found anywhere in the loaded model — "
            "can't compute a class activation map without one."
        )
    return last_conv


def _run_gradcam(input_tensor, target_layer):
    """
    The core Grad-CAM algorithm. Returns (cam, pred_class) where cam is a
    single-channel [1, 1, h, w] tensor at the target layer's own (small)
    spatial resolution — not yet resized to the photo.
    """
    activations = {}
    gradients = {}

    # Step 1: a forward hook records whatever tensor comes out of the target
    # conv layer during the forward pass — this is "A" in the paper, the
    # feature maps: one [h, w] grid per output channel.
    def _save_activations(module, inputs, output):
        activations['value'] = output

    # Step 2: a backward hook records the gradient flowing back INTO that
    # same output during backprop — i.e. d(class score)/d(A). Autograd calls
    # this automatically once we call .backward() below.
    def _save_gradients(module, grad_input, grad_output):
        gradients['value'] = grad_output[0]

    fwd_handle = target_layer.register_forward_hook(_save_activations)
    bwd_handle = target_layer.register_full_backward_hook(_save_gradients)

    try:
        _model.zero_grad(set_to_none=True)

        # Grad-CAM needs an autograd graph to backprop through, so — unlike
        # the plain inference pass in infer_image(), which wraps everything in
        # `with torch.no_grad()` — this forward pass must NOT be inside
        # no_grad. We also explicitly mark the input as requiring grad; that
        # guarantees every op downstream is tracked by autograd (even through
        # any layer whose own weights happen to be frozen), so the hooks above
        # are guaranteed to fire regardless of how this checkpoint was trained.
        input_tensor = input_tensor.clone().detach().requires_grad_(True)

        outputs = _model(input_tensor)             # forward pass -> raw logits [1, num_classes]
        pred_class = int(torch.argmax(outputs, dim=1).item())

        # Backprop the RAW logit for the predicted class — not the softmax
        # probability. Softmax mixes every class together (a class's
        # probability can shift just because a DIFFERENT class's score moved),
        # which would blur the answer to "what made THIS class win". The raw
        # score isolates that one class's evidence cleanly.
        class_score = outputs[0, pred_class]
        class_score.backward()

        A = activations['value']       # [1, C, h, w]  feature maps at the target layer
        dSdA = gradients['value']      # [1, C, h, w]  d(class_score)/d(A), same shape

        # Step 3: average each channel's gradient over its spatial extent to
        # get one number per channel — "on average, how much would turning
        # this whole channel up have increased the predicted class's score?"
        # That's the per-channel importance weight alpha_k from the paper
        # (global-average-pooled gradients).
        alpha = dSdA.mean(dim=(2, 3), keepdim=True)     # [1, C, 1, 1]

        # Step 4: weight each channel's activation map by its importance and
        # sum across channels into a single [h, w] map — channels that
        # mattered a lot (large alpha) dominate the result; channels that
        # didn't matter (alpha near 0) drop out.
        cam = (alpha * A).sum(dim=1, keepdim=True)      # [1, 1, h, w]

        # Step 5: ReLU. Grad-CAM only wants POSITIVE evidence for the
        # predicted class — the paper defines it as keeping only features with
        # "a positive influence on the class of interest". Negative values
        # (features that argued against this class) are clipped to zero rather
        # than shown as "cold" regions.
        cam = F.relu(cam)
    finally:
        # Always remove the hooks, even if something above raised — otherwise
        # every future forward/backward pass on this shared, process-wide
        # model keeps re-triggering these closures and leaking memory.
        fwd_handle.remove()
        bwd_handle.remove()

    return cam, pred_class


def _apply_jet_colormap(cam_2d):
    """
    Turn a single-channel [H, W] tensor with values in [0, 1] into a 3-channel
    RGB "jet"-style heatmap (deep blue = 0/no activation, through green and
    yellow, up to deep red = 1/max activation) — the classic Grad-CAM look.

    This is a small piecewise-linear approximation of the standard jet
    colormap, computed directly with torch tensor ops. It's done by hand
    instead of pulling in matplotlib/opencv because this codebase already
    keeps the heatmap path to PIL + torch only.
    """
    r = torch.clamp(torch.min(4 * cam_2d - 1.5, -4 * cam_2d + 4.5), 0, 1)
    g = torch.clamp(torch.min(4 * cam_2d - 0.5, -4 * cam_2d + 3.5), 0, 1)
    b = torch.clamp(torch.min(4 * cam_2d + 0.5, -4 * cam_2d + 2.5), 0, 1)
    return torch.stack([r, g, b], dim=0)   # [3, H, W]


def generate_heatmap(image: Image.Image, zones: dict) -> str:
    """
    Real Grad-CAM heatmap overlay — highlights the region(s) of the photo that
    actually drove the model's prediction, instead of the old hardcoded zone
    ellipses. Same signature and return type (base64 JPEG string) as before,
    so app.py's /api/scan route needs no changes.

    `zones` is accepted but unused here — it's model-output metadata (heel/
    ball/arch/toe scores), not something Grad-CAM needs. It stays in the
    signature purely so the call site in app.py doesn't have to change.
    """
    load_model()  # no-op if infer_image() already loaded it earlier in this request

    DISPLAY_SIZE = (300, 450)  # same canvas size the old fake heatmap used

    # Preprocess the image exactly like real inference does (224x224, same
    # normalization) so the CAM we compute lines up with what the model
    # actually saw — Grad-CAM is only meaningful relative to one specific
    # forward pass.
    input_tensor = preprocess_image(image).to(_device)

    target_layer = _find_last_conv_layer(_model)
    cam, _pred_class = _run_gradcam(input_tensor, target_layer)

    # cam is [1, 1, h, w] at the target conv layer's own small resolution
    # (e.g. 7x7 for a 224x224 input — MobileNetV2 downsamples by 32x total).
    # Bilinearly upsample it to the display canvas size so it can be overlaid
    # pixel-for-pixel on the photo. This upsampling step is exactly why
    # Grad-CAM heatmaps look like soft blurry blobs rather than sharp edges —
    # the underlying signal really is that spatially coarse.
    cam = F.interpolate(
        cam, size=(DISPLAY_SIZE[1], DISPLAY_SIZE[0]), mode='bilinear', align_corners=False
    )[0, 0]  # -> [H, W]

    # Normalize to [0, 1] so the colormap always spans its full range for this
    # particular image, regardless of the raw magnitude of its activations.
    cam_min, cam_max = cam.min(), cam.max()
    cam = (cam - cam_min) / (cam_max - cam_min + 1e-8)

    heatmap_rgb = _apply_jet_colormap(cam)  # [3, H, W], values in [0, 1]

    # The original photo, resized to the same canvas, as a [3, H, W] tensor.
    img_resized = image.convert('RGB').resize(DISPLAY_SIZE, Image.LANCZOS)
    img_tensor = transforms.ToTensor()(img_resized)

    # Standard Grad-CAM overlay: alpha-blend the colored heatmap over the
    # original photo (heatmap * alpha + photo * (1 - alpha)) so the anatomy
    # underneath the colors is still visible.
    ALPHA = 0.45
    blended = (img_tensor * (1 - ALPHA) + heatmap_rgb * ALPHA).clamp(0, 1)

    blended_img = transforms.ToPILImage()(blended)

    buf = io.BytesIO()
    blended_img.save(buf, format='JPEG', quality=88)
    return base64.b64encode(buf.getvalue()).decode('utf-8')


def calculate_baseline(scans: list) -> dict:
    """
    Calculate average zone scores from first 3 scans.
    """
    if len(scans) == 0:
        return {'heel': 0, 'ball': 0, 'arch': 0, 'toe': 0}
    
    n = min(3, len(scans))
    return {
        'heel': sum(s.heel for s in scans[:n]) / n,
        'ball': sum(s.ball for s in scans[:n]) / n,
        'arch': sum(s.arch for s in scans[:n]) / n,
        'toe': sum(s.toe for s in scans[:n]) / n,
    }


def calculate_baseline_diff(current_zones: dict, baseline: dict) -> dict:
    """
    Calculate percentage difference from baseline.
    """
    return {
        'heel': int((current_zones['heel'] - baseline['heel']) / max(baseline['heel'], 1) * 100),
        'ball': int((current_zones['ball'] - baseline['ball']) / max(baseline['ball'], 1) * 100),
        'arch': int((current_zones['arch'] - baseline['arch']) / max(baseline['arch'], 1) * 100),
        'toe': int((current_zones['toe'] - baseline['toe']) / max(baseline['toe'], 1) * 100),
    }


def calculate_trend(current_risk: int, previous_scans: list) -> tuple:
    """
    Calculate trend vs previous scan.
    Returns: (trend_direction, trend_percentage)
    """
    if not previous_scans or len(previous_scans) == 0:
        return ('new', 0.0)
    
    last_risk = previous_scans[0].overall_risk
    diff = current_risk - last_risk
    
    if abs(diff) <= 3:
        trend = 'stable'
    elif diff > 3:
        trend = 'increasing'
    else:
        trend = 'decreasing'
    
    pct = abs(diff) / max(last_risk, 1) * 100
    
    return (trend, round(pct, 1))

