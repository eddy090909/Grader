# Alex Brown
count = 0
while count < 10:
    text = input("Enter a number: ")
    try:
        number = float(text)
    except ValueError:
        print("Invalid input")
        continue
    while number > 0:
        print("positive")
    if number < 0:
        print("negative")
    elif number == 0:
        print("zero")
    count += 1
