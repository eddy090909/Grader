def read_number(prompt):
    """Keep asking until the user types a number."""
    while True:
        text = input(prompt)
        try:
            return float(text)
        except ValueError:
            print("Invalid input")


def classify(number):
    if number > 0:
        return "positive"
    if number < 0:
        return "negative"
    return "zero"
