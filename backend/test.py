import torch

# Load the .pth file
checkpoint = torch.load('path/to/your/sole_best.pth', map_location='cpu')

# Check the type
print(type(checkpoint))
print("Keys:" if isinstance(checkpoint, dict) else "This is a full model object")

if isinstance(checkpoint, dict):
    print("Keys in state_dict:", list(checkpoint.keys())[:5])